import { Redis } from '@upstash/redis'

/**
 * Shared Upstash client for request-time code such as API routes. Returns null when Redis is not
 * configured, so callers fall back to in-memory.
 *
 * Do not call this from an ISR or static page render: the client fetches with `cache: 'no-store'`,
 * which Next.js rejects there with "Page changed from static to dynamic at runtime" (see #194).
 */
export function getRedisClient(label: string): Redis | null {
  // The Vercel Upstash integration injects KV_REST_API_*; UPSTASH_REDIS_REST_* stays for local .env files.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN

  if (!url || !token) {
    return null
  }

  try {
    return new Redis({ url, token })
  } catch (error) {
    console.error(`[${label}] Failed to initialize Redis:`, error)
    return null
  }
}
