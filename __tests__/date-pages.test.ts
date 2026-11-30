/** @jest-environment node */
import { describe, it, expect } from '@jest/globals'
import {
  parseDateSlug,
  formatDateSlug,
  isInArchiveRange,
  adjacentSlugs,
  allArchiveSlugs,
  slugsForYear,
  formatLongDate,
  dateSearchWindow,
  buildDateMetadataText,
  chunkUrls,
  SITEMAP_URL_LIMIT,
} from '../src/lib/date-pages'

describe('parseDateSlug', () => {
  it('parses a valid slug', () => {
    expect(parseDateSlug('1985-07-13')).toEqual({ year: 1985, month: 7, day: 13 })
  })
  it('accepts the first and last archive days', () => {
    expect(parseDateSlug('1958-01-01')).toEqual({ year: 1958, month: 1, day: 1 })
    expect(parseDateSlug('2020-12-31')).toEqual({ year: 2020, month: 12, day: 31 })
  })
  it('rejects malformed slugs', () => {
    for (const bad of ['', '1985-7-13', '85-07-13', '1985/07/13', '1985-07-13x', ' 1985-07-13', '1985-07-13\n', '10-January-1958', 'abcd-ef-gh']) {
      expect(parseDateSlug(bad)).toBeNull()
    }
  })
  it('rejects dates that are not on the calendar', () => {
    for (const bad of ['1985-02-30', '1985-13-01', '1985-00-10', '1985-04-31', '2019-02-29', '1985-01-00']) {
      expect(parseDateSlug(bad)).toBeNull()
    }
  })
  it('accepts a real leap day', () => {
    expect(parseDateSlug('1984-02-29')).toEqual({ year: 1984, month: 2, day: 29 })
    expect(parseDateSlug('2000-02-29')).not.toBeNull()
    expect(parseDateSlug('1900-02-29')).toBeNull()
  })
  it('rejects dates outside the archive range', () => {
    expect(parseDateSlug('1957-12-31')).toBeNull()
    expect(parseDateSlug('2021-01-01')).toBeNull()
    expect(parseDateSlug('0001-01-01')).toBeNull()
    expect(parseDateSlug('9999-12-31')).toBeNull()
  })
  it('rejects non-strings', () => {
    expect(parseDateSlug(undefined as unknown as string)).toBeNull()
    expect(parseDateSlug(19850713 as unknown as string)).toBeNull()
  })
})

describe('formatDateSlug', () => {
  it('zero pads', () => {
    expect(formatDateSlug({ year: 1985, month: 7, day: 3 })).toBe('1985-07-03')
  })
  it('round trips with parseDateSlug', () => {
    expect(formatDateSlug(parseDateSlug('2001-11-09')!)).toBe('2001-11-09')
  })
})

describe('isInArchiveRange', () => {
  it('checks the year bounds', () => {
    expect(isInArchiveRange(1958)).toBe(true)
    expect(isInArchiveRange(2020)).toBe(true)
    expect(isInArchiveRange(1957)).toBe(false)
    expect(isInArchiveRange(2021)).toBe(false)
  })
})

describe('adjacentSlugs', () => {
  it('moves across month and year boundaries', () => {
    expect(adjacentSlugs('1985-07-31')).toEqual({ prev: '1985-07-30', next: '1985-08-01' })
    expect(adjacentSlugs('1985-12-31')).toEqual({ prev: '1985-12-30', next: '1986-01-01' })
    expect(adjacentSlugs('1985-01-01')).toEqual({ prev: '1984-12-31', next: '1985-01-02' })
  })
  it('handles leap days', () => {
    expect(adjacentSlugs('1984-02-28').next).toBe('1984-02-29')
    expect(adjacentSlugs('1984-03-01').prev).toBe('1984-02-29')
    expect(adjacentSlugs('1985-03-01').prev).toBe('1985-02-28')
  })
  it('has no link past the ends of the archive', () => {
    expect(adjacentSlugs('1958-01-01').prev).toBeNull()
    expect(adjacentSlugs('2020-12-31').next).toBeNull()
    expect(adjacentSlugs('1958-01-01').next).toBe('1958-01-02')
  })
})

describe('slug lists', () => {
  it('lists 365 or 366 days per year', () => {
    expect(slugsForYear(1985)).toHaveLength(365)
    expect(slugsForYear(1984)).toHaveLength(366)
    expect(slugsForYear(1984)[0]).toBe('1984-01-01')
    expect(slugsForYear(1984)[365]).toBe('1984-12-31')
  })
  it('returns nothing for years outside the archive', () => {
    expect(slugsForYear(1957)).toEqual([])
    expect(slugsForYear(2021)).toEqual([])
  })
  it('covers the whole archive once, in order, all valid', () => {
    const all = allArchiveSlugs()
    // 1958-2020 inclusive: 63 years, 16 leap years (1960..2020 step 4)
    expect(all).toHaveLength(63 * 365 + 16)
    expect(new Set(all).size).toBe(all.length)
    expect(all[0]).toBe('1958-01-01')
    expect(all[all.length - 1]).toBe('2020-12-31')
    expect(all.every((s) => parseDateSlug(s) !== null)).toBe(true)
    expect([...all].sort()).toEqual(all)
  })
})

describe('formatLongDate', () => {
  it('writes the full date with the weekday', () => {
    expect(formatLongDate({ year: 1985, month: 7, day: 13 })).toBe('Saturday, July 13, 1985')
  })
  it('does not depend on the host time zone', () => {
    expect(formatLongDate({ year: 1958, month: 1, day: 1 })).toBe('Wednesday, January 1, 1958')
  })
})

describe('dateSearchWindow', () => {
  it('spans three days either side of the date, anchored on the date', () => {
    const w = dateSearchWindow({ year: 1985, month: 7, day: 13 })
    const anchor = Math.floor(new Date(1985, 6, 13).getTime() / 1000)
    expect(w.anchor).toBe(anchor)
    expect(w.start).toBe(Math.floor(new Date(1985, 6, 10).getTime() / 1000))
    expect(w.end).toBe(Math.floor(new Date(1985, 6, 16, 23, 59, 59, 999).getTime() / 1000))
  })
})

describe('buildDateMetadataText', () => {
  it('makes a unique title and description from real content', () => {
    const a = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, { topSong: 'Sussudio by Phil Collins', topMovie: 'Back to the Future' })
    const b = buildDateMetadataText({ year: 1985, month: 7, day: 14 }, { topSong: 'Sussudio by Phil Collins', topMovie: 'Back to the Future' })
    expect(a.title).toContain('July 13, 1985')
    expect(a.title).not.toBe(b.title)
    expect(a.description).not.toBe(b.description)
    expect(a.description).toContain('Sussudio by Phil Collins')
    expect(a.description).toContain('Back to the Future')
  })
  it('still reads fine with no song or movie', () => {
    const t = buildDateMetadataText({ year: 1958, month: 1, day: 1 }, {})
    expect(t.description).toContain('January 1, 1958')
    expect(t.description).not.toMatch(/undefined|null/)
  })
  it('does not mention prices or events when those sections are empty', () => {
    const t = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, { topSong: 'Sussudio by Phil Collins', topMovie: 'Back to the Future' })
    expect(t.description).not.toMatch(/price|event/i)
    const none = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, {})
    expect(none.description).not.toMatch(/price|event/i)
  })
  it('names only the prices and events sections that are present', () => {
    const base = { topSong: 'Sussudio by Phil Collins', topMovie: 'Back to the Future' }
    const p = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, { ...base, hasPrices: true })
    expect(p.description).toMatch(/prices/)
    expect(p.description).not.toMatch(/event/)
    const e = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, { ...base, hasEvents: true })
    expect(e.description).toMatch(/events/)
    expect(e.description).not.toMatch(/price/)
    const both = buildDateMetadataText({ year: 1985, month: 7, day: 13 }, { ...base, hasPrices: true, hasEvents: true })
    expect(both.description).toContain('prices and events')
  })
  it('keeps the description short enough for a search snippet and free of em dashes', () => {
    const t = buildDateMetadataText(
      { year: 1985, month: 7, day: 13 },
      { topSong: 'A'.repeat(200), topMovie: 'B'.repeat(200) }
    )
    expect(t.description.length).toBeLessThanOrEqual(160)
    expect(t.description).not.toContain('—')
    expect(t.title).not.toContain('—')
  })
})

describe('chunkUrls', () => {
  it('splits a list at the limit', () => {
    expect(chunkUrls(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([['a', 'b'], ['c', 'd'], ['e']])
    expect(chunkUrls([], 2)).toEqual([])
  })
  it('rejects a non-positive size', () => {
    expect(() => chunkUrls(['a'], 0)).toThrow()
  })
  it('keeps the whole archive well under the 50,000 URL sitemap limit', () => {
    expect(SITEMAP_URL_LIMIT).toBe(50000)
    expect(allArchiveSlugs().length).toBeLessThan(SITEMAP_URL_LIMIT)
  })
})
