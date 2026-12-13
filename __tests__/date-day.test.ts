/** @jest-environment node */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals'
const mockSearch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockFetch = jest.fn<(...a: unknown[]) => Promise<unknown>>()
const mockCapture = jest.fn()
const mockExec = jest.fn<() => Promise<unknown[]>>()
const mockIncr = jest.fn()
const mockExpire = jest.fn()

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

jest.mock('@upstash/redis', () => {
  class Redis {
    multi() {
      const chain = {
        incr: (k: string) => (mockIncr(k), chain),
        expire: (k: string, s: number) => (mockExpire(k, s), chain),
        exec: () => mockExec(),
      }
      return chain
    }
  }
  return { Redis }
})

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
  const okResults = { songs: [song], movies: [], prices: [], events: [] }
  beforeEach(() => {
    mockSearch.mockReset()
    mockSearch.mockResolvedValue(okResults)
    mockFetch.mockReset()
    mockFetch.mockRejectedValue(new Error('ECONNREFUSED'))
    global.fetch = mockFetch as unknown as typeof fetch
    mockExec.mockReset()
    mockIncr.mockReset()
    mockExpire.mockReset()
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.test'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
  })
  afterEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
  })

  it('searches while the shared daily count is under the limit, on a per-UTC-day key with a 48h expiry', async () => {
    mockExec.mockResolvedValue([1, 1])
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    expect(mockIncr).toHaveBeenCalledWith(`algolia:date-renders:${new Date().toISOString().slice(0, 10)}`)
    expect(mockExpire).toHaveBeenCalledWith(expect.stringMatching(/^algolia:date-renders:\d{4}-\d{2}-\d{2}$/), 48 * 60 * 60)
    expect(mockSearch).toHaveBeenCalledTimes(1)
  })

  it('degrades without calling Algolia once the shared count passes the limit', async () => {
    const { DAY_RENDER_BUDGET_PER_DAY } = await import('../src/lib/date-day')
    mockExec.mockResolvedValue([DAY_RENDER_BUDGET_PER_DAY + 1, 1])
    expect((await loadDayData('1993-03-18')).kind).toBe('degraded')
    expect(mockSearch).not.toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('uses the KV_REST_API_* names the Vercel Upstash integration injects', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
    process.env.KV_REST_API_URL = 'https://redis.example.test'
    process.env.KV_REST_API_TOKEN = 'test-token'
    try {
      mockExec.mockResolvedValue([1, 1])
      expect((await loadDayData('1993-03-18')).kind).toBe('ok')
      expect(mockIncr).toHaveBeenCalledTimes(1)
    } finally {
      delete process.env.KV_REST_API_URL
      delete process.env.KV_REST_API_TOKEN
    }
  })

  it('falls back to the in-memory budget when Redis errors, and never throws', async () => {
    mockExec.mockRejectedValue(new Error('redis down'))
    expect((await loadDayData('1993-03-18')).kind).toBe('ok')
    expect(mockSearch).toHaveBeenCalledTimes(1)
  })

  it('falls back to the in-memory budget when Redis is slow', async () => {
    jest.useFakeTimers()
    try {
      mockExec.mockReturnValue(new Promise(() => {}))
      const pending = loadDayData('1993-03-18')
      await jest.advanceTimersByTimeAsync(1000)
      expect((await pending).kind).toBe('ok')
    } finally {
      jest.useRealTimers()
    }
  })
})
