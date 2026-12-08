/** @jest-environment node */
import { describe, it, expect, jest, beforeEach } from '@jest/globals'
const mockSearch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockFetch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockCapture = jest.fn()

jest.mock('../src/lib/algolia', () => {
  class AlgoliaUnavailableError extends Error {
    constructor(cause: unknown) {
      super('Algolia search failed', { cause })
      this.name = 'AlgoliaUnavailableError'
    }
  }
  return { AlgoliaUnavailableError, searchAllIndices: (...a: unknown[]) => mockSearch(...a) }
})
jest.mock('@sentry/nextjs', () => ({ captureException: (e: unknown, ctx?: unknown) => mockCapture(e, ctx) }))

import { AlgoliaUnavailableError } from '../src/lib/algolia'
import { loadDayData } from '../src/lib/date-day'

const song = { objectID: 's1' }

describe('loadDayData', () => {
  beforeEach(() => {
    mockSearch.mockReset()
    mockFetch.mockReset()
    mockFetch.mockRejectedValue(new Error('ECONNREFUSED'))
    global.fetch = mockFetch as unknown as typeof fetch
    mockCapture.mockReset()
  })

  it('degrades instead of throwing when Algolia is unavailable, caps the cache at one hour and reports once', async () => {
    const err = new AlgoliaUnavailableError(new Error('application is blocked'))
    mockSearch.mockRejectedValue(err)
    const out = await loadDayData('1993-03-18')
    expect(out.kind).toBe('degraded')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0]?.[1]).toEqual({ next: { revalidate: 3600 } })
    expect(mockCapture).toHaveBeenCalledWith(err, { fingerprint: ['algolia-unavailable'], level: 'warning' })
  })

  it('reports a sustained outage once per window, not once per request', async () => {
    mockSearch.mockRejectedValue(new AlgoliaUnavailableError(new Error('application is blocked')))
    for (const d of ['1993-03-18', '1993-03-19', '1993-03-20']) {
      expect((await loadDayData(d)).kind).toBe('degraded')
    }
    // The first test in this file already used this instance's report for the window.
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('still throws errors that are not an Algolia outage', async () => {
    mockSearch.mockRejectedValue(new TypeError('boom'))
    await expect(loadDayData('1993-03-18')).rejects.toBeInstanceOf(TypeError)
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('returns ok and leaves caching alone when Algolia answers', async () => {
    mockSearch.mockResolvedValue({ songs: [song], movies: [], prices: [], events: [] })
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('returns missing for a date with no records, and for a bad slug without querying', async () => {
    mockSearch.mockResolvedValue({ songs: [], movies: [], prices: [], events: [] })
    expect((await loadDayData('1993-03-18')).kind).toBe('missing')
    mockSearch.mockClear()
    expect((await loadDayData('nonsense')).kind).toBe('missing')
    expect(mockSearch).not.toHaveBeenCalled()
  })
})

describe('date page render budget', () => {
  it('fits the Algolia Build plan: at most about 5 searches per render, 10,000 searches a month', async () => {
    const { DAY_RENDER_BUDGET_PER_DAY, DAY_RENDER_BUDGET_WINDOW_MS } = await import('../src/lib/date-day')
    expect(DAY_RENDER_BUDGET_WINDOW_MS).toBe(24 * 60 * 60 * 1000)
    expect(DAY_RENDER_BUDGET_PER_DAY * 5 * 31).toBeLessThanOrEqual(10_000)
  })
})
