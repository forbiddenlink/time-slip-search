import { describe, it, expect } from '@jest/globals'
import { getAutocompleteSuggestions } from '@/lib/autocomplete-suggestions'

const texts = (query: string, recent: string[] = []) =>
  getAutocompleteSuggestions(query, recent).map((s) => s.text)

describe('getAutocompleteSuggestions', () => {
  it('suggests dates that match a partial query', () => {
    expect(texts('july')).toEqual(expect.arrayContaining(['July 20, 1969', 'July 4, 1976']))
  })

  it('does not suggest exactly what is already typed', () => {
    expect(texts('july 20, 1969')).toEqual([])
    expect(texts('March 15, 1987', ['March 15, 1987'])).toEqual([])
  })

  it('still suggests longer matches of a complete year', () => {
    const results = texts('1969')
    expect(results).not.toContain('1969')
    expect(results).toContain('July 20, 1969')
  })
})
