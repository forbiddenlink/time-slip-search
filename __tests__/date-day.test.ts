/** @jest-environment node */
import { describe, it, expect, jest, beforeEach } from '@jest/globals'
const mockSearch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockFetch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockCapture = jest.fn()
const mockRedisConfig = jest.fn<() => { url: string; token: string } | null>(() => null)
const mockMultiExec = jest.fn<(...a: unknown[]) => Promise<unknown[]>>()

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
jest.mock('../src/lib/upstash', () => ({
  getRedisRestConfig: () => mockRedisConfig(),
  redisMultiExecWithoutFetch: (...a: unknown[]) => mockMultiExec(...a),
}))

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

describe('global date page render budget (Upstash)', () => {
  const config = { url: 'https://redis.example.test', token: 'test-token' }
  beforeEach(() => {
    mockSearch.mockReset()
    mockSearch.mockResolvedValue({ songs: [song], movies: [], prices: [], events: [] })
    mockFetch.mockReset()
    mockFetch.mockRejectedValue(new Error('ECONNREFUSED'))
    global.fetch = mockFetch as unknown as typeof fetch
    mockMultiExec.mockReset()
    mockRedisConfig.mockReset()
    mockRedisConfig.mockReturnValue(config)
  })

  it('searches while the shared daily count is under the limit, on a per-UTC-day key with a 48h expiry', async () => {
    mockMultiExec.mockResolvedValue([1, 1])
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    const key = `algolia:date-renders:${new Date().toISOString().slice(0, 10)}`
    expect(mockMultiExec).toHaveBeenCalledWith(config, [['INCR', key], ['EXPIRE', key, 48 * 60 * 60]], 500)
    expect(mockSearch).toHaveBeenCalledTimes(1)
    // No fetch at all on the happy path: a fetch here is what broke the ISR render in #192.
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('degrades without calling Algolia once the shared count passes the limit', async () => {
    const { DAY_RENDER_BUDGET_PER_DAY } = await import('../src/lib/date-day')
    mockMultiExec.mockResolvedValue([DAY_RENDER_BUDGET_PER_DAY + 1, 1])
    expect((await loadDayData('1993-03-18')).kind).toBe('degraded')
    expect(mockSearch).not.toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0]?.[1]).toEqual({ next: { revalidate: 3600 } })
  })

  it('falls back to the in-memory budget when Redis errors or times out, and never throws', async () => {
    mockMultiExec.mockRejectedValue(new Error('Upstash multi-exec timeout'))
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    expect(mockSearch).toHaveBeenCalledTimes(1)
  })

  it('falls back to the in-memory budget when Redis returns something that is not a count', async () => {
    mockMultiExec.mockResolvedValue(['nope'])
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    expect(mockSearch).toHaveBeenCalledTimes(1)
  })
})
