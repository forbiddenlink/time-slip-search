/** @jest-environment node */
// The real Algolia module, so the error arrives wrapped the way it does in production.
import { describe, it, expect, jest, beforeAll } from '@jest/globals'
import { NextRequest } from 'next/server'
import { POST } from '../../src/app/api/chat/route'

jest.mock('../../src/lib/rate-limit', () => ({
  checkRateLimit: async () => ({ allowed: true, remaining: 29, resetAt: 2000000000000 }),
  getClientIdentifier: () => 'test-client',
}))
jest.mock('../../src/lib/cache', () => ({
  getCache: async () => null, setCache: async () => {}, createCacheKey: () => 'test-cache', CACHE_TTL: { SEARCH_RESULTS: 3600 },
}))

const request = (): NextRequest =>
  new NextRequest('https://example.com/api/chat', { method: 'POST', body: JSON.stringify({ message: '1987' }), headers: { 'Content-Type': 'application/json' } })

describe('Chat API without Algolia credentials', () => {
  beforeAll(() => {
    // Removed so this test never reaches a live index.
    delete process.env.NEXT_PUBLIC_ALGOLIA_APP_ID
    delete process.env.ALGOLIA_SEARCH_API_KEY
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('asks for configuration, on the first request and while the breaker is open', async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await POST(request())
      expect(response.status).toBe(503)
      expect((await response.json()).error).toBe('Configuration required')
    }
  })
})
