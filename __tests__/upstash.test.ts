import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals'
import { Redis } from '@upstash/redis'
import { getRedisClient } from '@/lib/upstash'

jest.mock('@upstash/redis', () => ({ Redis: jest.fn().mockImplementation((opts: unknown) => ({ opts })) }))

const NAMES = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']

describe('getRedisClient', () => {
  const saved: Record<string, string | undefined> = {}
  beforeEach(() => {
    for (const n of NAMES) { saved[n] = process.env[n]; delete process.env[n] }
    ;(Redis as unknown as jest.Mock).mockClear()
  })
  afterEach(() => {
    for (const n of NAMES) { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n] }
  })

  it('returns null when no Redis env is set', () => {
    expect(getRedisClient('Test')).toBeNull()
  })

  it('uses UPSTASH_REDIS_REST_* when set', () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://u.example'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'u-token'
    expect(getRedisClient('Test')).not.toBeNull()
    expect(Redis).toHaveBeenCalledWith({ url: 'https://u.example', token: 'u-token' })
  })

  it('falls back to the KV_REST_API_* names the Vercel Upstash integration injects', () => {
    process.env.KV_REST_API_URL = 'https://kv.example'
    process.env.KV_REST_API_TOKEN = 'kv-token'
    expect(getRedisClient('Test')).not.toBeNull()
    expect(Redis).toHaveBeenCalledWith({ url: 'https://kv.example', token: 'kv-token' })
  })

  it('prefers UPSTASH_* over KV_* when both are set', () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://u.example'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'u-token'
    process.env.KV_REST_API_URL = 'https://kv.example'
    process.env.KV_REST_API_TOKEN = 'kv-token'
    getRedisClient('Test')
    expect(Redis).toHaveBeenCalledWith({ url: 'https://u.example', token: 'u-token' })
  })
})
