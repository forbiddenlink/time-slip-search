import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { Redis } from '@upstash/redis'

/** Upstash REST endpoint and token, or null when Redis is not configured. */
export function getRedisRestConfig(): { url: string; token: string } | null {
  // The Vercel Upstash integration injects KV_REST_API_*; UPSTASH_REDIS_REST_* stays for local .env files.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
  return url && token ? { url, token } : null
}

/**
 * Shared Upstash client for request-time code such as API routes. Returns null when Redis is not
 * configured, so callers fall back to in-memory.
 *
 * Do not call this from an ISR or static page render: the client fetches with `cache: 'no-store'`,
 * which Next.js rejects there with "Page changed from static to dynamic at runtime" (see #194).
 */
export function getRedisClient(label: string): Redis | null {
  const config = getRedisRestConfig()
  if (!config) {
    return null
  }

  try {
    return new Redis(config)
  } catch (error) {
    console.error(`[${label}] Failed to initialize Redis:`, error)
    return null
  }
}

/**
 * Run commands as one Upstash REST transaction over node:http(s) instead of fetch, for ISR and static page
 * renders. Next.js tracks fetch there, and the SDK's `cache: 'no-store'` fetch makes it throw "Page changed from
 * static to dynamic at runtime" (#194); node:http is not tracked. Rejects on an HTTP error, a command error, or
 * after `timeoutMs`, so callers can fall back.
 */
export function redisMultiExecWithoutFetch(
  config: { url: string; token: string },
  commands: (string | number)[][],
  timeoutMs: number,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const target = new URL('/multi-exec', config.url)
    const send = target.protocol === 'http:' ? httpRequest : httpsRequest
    const payload = JSON.stringify(commands)
    const req = send(
      target,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => { body += chunk })
        res.on('end', () => {
          clearTimeout(timer)
          const status = res.statusCode ?? 0
          if (status < 200 || status >= 300) {
            reject(new Error(`Upstash multi-exec failed with HTTP ${status}`))
            return
          }
          try {
            const replies = JSON.parse(body) as { result?: unknown; error?: string }[]
            const failed = replies.find((r) => r.error !== undefined)
            if (failed) {
              reject(new Error(`Upstash command failed: ${failed.error}`))
              return
            }
            resolve(replies.map((r) => r.result))
          } catch (error) {
            reject(error)
          }
        })
      },
    )
    const timer = setTimeout(() => req.destroy(new Error('Upstash multi-exec timeout')), timeoutMs)
    req.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    req.end(payload)
  })
}
