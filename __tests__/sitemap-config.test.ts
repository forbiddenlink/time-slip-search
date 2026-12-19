/** @jest-environment node */
import { describe, it, expect } from '@jest/globals'

// eslint-disable-next-line @typescript-eslint/no-require-imports -- next-sitemap reads this CommonJS config, so the test loads it the same way
const config = require('../next-sitemap.config.js')

describe('next-sitemap config', () => {
  it('excludes API routes and the manifest', () => {
    expect(config.exclude).toEqual(
      expect.arrayContaining(['/api/*', '/manifest.webmanifest'])
    )
  })

  it('lists every real public page', async () => {
    const stub = {
      transform: async (_c: unknown, loc: string) => ({ loc: `https://example.com${loc}` }),
    }
    const extra = await config.additionalPaths(stub)
    const locs = extra.map((e: { loc: string }) => new URL(e.loc).pathname)
    expect(locs).toEqual(
      expect.arrayContaining(['/', '/about', '/contact', '/privacy-policy'])
    )
  })
})

describe('next-sitemap config date pages', () => {
  const stub = {
    transform: async (_c: unknown, loc: string) => ({ loc: `https://example.com${loc}` }),
  }

  async function dateLocs() {
    const extra = await config.additionalPaths(stub)
    return extra
      .map((e: { loc: string }) => new URL(e.loc).pathname)
      .filter((p: string) => p.startsWith('/date/'))
  }

  it('keeps the sitemap date count under the cap', async () => {
    const datePaths = await dateLocs()
    expect(datePaths.length).toBeGreaterThan(0)
    expect(datePaths.length).toBeLessThanOrEqual(1000)
  })

  it('lists exactly the curated famous dates, once each', async () => {
    const famous = await import('../src/lib/famous-dates.json')
    const expected = famous.default.map((fd: { year: number; date: string }) => `/date/${fd.year}-${fd.date}`)
    const datePaths = await dateLocs()
    expect([...datePaths].sort()).toEqual([...new Set(expected)].sort())
    expect(datePaths).toContain('/date/1969-07-20')
    expect(datePaths).not.toContain('/date/1985-07-14')
  })
})

describe('next-sitemap date range', () => {
  it('only lists real dates inside the archive years', async () => {
    const { ARCHIVE_MIN_YEAR, ARCHIVE_MAX_YEAR } = await import('../src/lib/archive')
    const { parseDateSlug } = await import('../src/lib/date-pages')
    const stub = { transform: async (_c: unknown, loc: string) => ({ loc }) }
    const extra = await config.additionalPaths(stub)
    const dates = extra.map((e: { loc: string }) => e.loc).filter((p: string) => p.startsWith('/date/'))
    for (const d of dates) {
      const parts = parseDateSlug(d.replace('/date/', ''))
      expect(parts).not.toBeNull()
      expect(parts!.year).toBeGreaterThanOrEqual(ARCHIVE_MIN_YEAR)
      expect(parts!.year).toBeLessThanOrEqual(ARCHIVE_MAX_YEAR)
    }
  })
})
