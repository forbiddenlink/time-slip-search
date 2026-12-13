/** @jest-environment node */
import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { redisMultiExecWithoutFetch } from '@/lib/upstash'

type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void

let server: Server
let url: string
let handler: Handler

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => { body += c.toString() })
    req.on('end', () => handler(req, body, res))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

describe('redisMultiExecWithoutFetch', () => {
  const fetchSpy = jest.fn()
  beforeEach(() => {
    fetchSpy.mockReset()
    global.fetch = fetchSpy as unknown as typeof fetch
  })

  it('posts the commands to /multi-exec with the bearer token and returns each result, without calling fetch', async () => {
    let seen: { method?: string; path?: string; auth?: string; body?: string } = {}
    handler = (req, body, res) => {
      seen = { method: req.method, path: req.url, auth: req.headers.authorization, body }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify([{ result: 7 }, { result: 1 }]))
    }
    const out = await redisMultiExecWithoutFetch({ url, token: 'test-token' }, [['INCR', 'k'], ['EXPIRE', 'k', 172800]], 1000)
    expect(out).toEqual([7, 1])
    expect(seen).toEqual({
      method: 'POST',
      path: '/multi-exec',
      auth: 'Bearer test-token',
      body: JSON.stringify([['INCR', 'k'], ['EXPIRE', 'k', 172800]]),
    })
    // The point of this helper: Next.js tracks fetch inside page renders (#194).
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects on a non-2xx response', async () => {
    handler = (_req, _body, res) => { res.statusCode = 401; res.end('{"error":"WRONGPASS"}') }
    await expect(redisMultiExecWithoutFetch({ url, token: 'bad' }, [['INCR', 'k']], 1000)).rejects.toThrow(/401/)
  })

  it('rejects when a command in the transaction errors', async () => {
    handler = (_req, _body, res) => { res.end(JSON.stringify([{ error: 'ERR wrong type' }])) }
    await expect(redisMultiExecWithoutFetch({ url, token: 't' }, [['INCR', 'k']], 1000)).rejects.toThrow(/wrong type/)
  })

  it('rejects after the timeout when Redis does not answer', async () => {
    handler = () => { /* never responds */ }
    const started = Date.now()
    await expect(redisMultiExecWithoutFetch({ url, token: 't' }, [['INCR', 'k']], 100)).rejects.toThrow(/timeout/)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
