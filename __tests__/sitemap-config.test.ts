/** @jest-environment node */
import { describe, it, expect } from '@jest/globals'

// eslint-disable-next-line @typescript-eslint/no-require-imports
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

  it('lists a URL for every archive date', async () => {
    const extra = await config.additionalPaths(stub)
    const paths = extra.map((e: { loc: string }) => new URL(e.loc).pathname)
    const datePaths = paths.filter((p: string) => p.startsWith('/date/'))
    expect(datePaths).toHaveLength(63 * 365 + 16)
    expect(datePaths).toContain('/date/1985-07-13')
    expect(datePaths).toContain('/date/1958-01-01')
    expect(datePaths).toContain('/date/2020-12-31')
    expect(datePaths).not.toContain('/date/2021-01-01')
  })

  it('keeps one sitemap file under the 50,000 URL limit', () => {
    expect(config.sitemapSize).toBe(50000)
  })
})

describe('next-sitemap date range', () => {
  it('matches the archive years', async () => {
    const { ARCHIVE_MIN_YEAR, ARCHIVE_MAX_YEAR } = await import('../src/lib/archive')
    const stub = { transform: async (_c: unknown, loc: string) => ({ loc }) }
    const extra = await config.additionalPaths(stub)
    const dates = extra.map((e: { loc: string }) => e.loc).filter((p: string) => p.startsWith('/date/')).sort()
    expect(dates[0]).toBe(`/date/${ARCHIVE_MIN_YEAR}-01-01`)
    expect(dates[dates.length - 1]).toBe(`/date/${ARCHIVE_MAX_YEAR}-12-31`)
  })
})
