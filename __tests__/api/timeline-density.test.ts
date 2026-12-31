/** @jest-environment node */
import { describe, it, expect, jest } from '@jest/globals'
import * as route from '../../src/app/api/timeline/density/route'
import { getYearDensity } from '../../src/lib/algolia'

jest.mock('../../src/lib/algolia', () => ({ getYearDensity: jest.fn() }))

describe('Timeline density API', () => {
  it('has no route cache that could keep a failed revalidation for an hour', () => {
    expect((route as { revalidate?: number }).revalidate).toBeUndefined()
    expect((route as { dynamic?: string }).dynamic).toBe('force-dynamic')
  })

  it('lets the CDN cache a success and never a failure', async () => {
    jest.mocked(getYearDensity).mockResolvedValueOnce({ 1987: 3 })
    expect((await route.GET()).headers.get('Cache-Control')).toContain('s-maxage=3600')
    jest.mocked(getYearDensity).mockRejectedValueOnce(new Error('down'))
    const failed = await route.GET()
    expect(failed.status).toBe(503)
    expect(failed.headers.get('Cache-Control')).toBe('no-store')
  })
})
