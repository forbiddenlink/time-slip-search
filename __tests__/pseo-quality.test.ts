/** @jest-environment node */
// pSEO quality gate for the /date/YYYY-MM-DD pages (about 22,900 of them).
// Page CONTENT (songs, movies, prices, events) lives in Algolia and is fetched at request time, so this repo
// has no local content dataset to audit. This gate covers what is deterministic and local: the URL set that
// feeds the sitemap, and title/description uniqueness and shape for every date under every combination of
// available facts. Thin-content gating for content itself is the runtime check in src/app/date/[date]/page.tsx
// (loadDay returns a 404 for a date with zero archive rows and throws if Algolia fails, so a blank page is never cached).
// Checks adapted from github.com/lisbeth718/pseo-skills (MIT): pseo-quality-guard, pseo-scale.
import { describe, it, expect } from '@jest/globals'
import { allArchiveSlugs, buildDateMetadataText, parseDateSlug, SITEMAP_URL_LIMIT } from '../src/lib/date-pages'

const slugs = allArchiveSlugs()
// The skill suggests 30. The shortest real title today is 28 ("What Happened on May 1, 1958"), so lock in 25.
const MIN_TITLE = 25

const FACT_SETS = [
  {},
  { topSong: 'Sussudio by Phil Collins' },
  { topMovie: 'Back to the Future' },
  { topSong: 'Sussudio by Phil Collins', topMovie: 'Back to the Future' },
  { topSong: 'S'.repeat(200), topMovie: 'M'.repeat(200), hasPrices: true, hasEvents: true },
  { hasPrices: true, hasEvents: true },
]

describe('pSEO quality gate: date pages', () => {
  it('has a unique, valid slug for every page and fits one sitemap file', () => {
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs.every((s) => parseDateSlug(s) !== null)).toBe(true)
    expect(slugs.length).toBeLessThanOrEqual(SITEMAP_URL_LIMIT)
    console.log(`pseo date pages: ${slugs.length} slugs`)
  })

  it.each(FACT_SETS.map((f, i) => [i, f] as const))('title and description are unique per date and well formed (fact set %i)', (_i, facts) => {
    const titles = new Set<string>()
    const descriptions = new Set<string>()
    for (const slug of slugs) {
      const { title, description } = buildDateMetadataText(parseDateSlug(slug)!, facts)
      titles.add(title)
      descriptions.add(description)
      expect(title.length).toBeGreaterThanOrEqual(MIN_TITLE)
      expect(title.length).toBeLessThanOrEqual(70)
      expect(description.length).toBeGreaterThanOrEqual(40)
      expect(description.length).toBeLessThanOrEqual(160)
      expect(description).not.toMatch(/undefined|null|\{|\}/)
    }
    expect(titles.size).toBe(slugs.length)
    expect(descriptions.size).toBe(slugs.length)
  })
})
