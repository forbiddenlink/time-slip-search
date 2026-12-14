/** @jest-environment node */
import { describe, it, expect, jest } from '@jest/globals'

const mockLoad = jest.fn<(slug: string) => Promise<unknown>>()
jest.mock('../src/lib/date-day', () => {
  class DateUnavailableError extends Error {
    constructor() {
      super('Date page unavailable')
      this.name = 'DateUnavailableError'
    }
  }
  return { loadDayData: (s: string) => mockLoad(s), DateUnavailableError }
})
jest.mock('../src/components/layout/SiteChrome', () => ({ SiteHeader: () => null, SiteFooter: () => null }))

import DatePage, { generateMetadata } from '../src/app/date/[date]/page'
import { DateUnavailableError } from '../src/lib/date-day'

const parts = { year: 1960, month: 10, day: 30 }
const props = { params: Promise.resolve({ date: '1960-10-30' }) }

// A degraded day (budget spent or Algolia down) must fail the render. A failed ISR render is never cached
// and reaches the crawler as a retryable 5xx. A 200 with robots noindex is cached and sticks in the index.
describe('date page when the day is degraded', () => {
  it('throws from the page instead of rendering a cacheable placeholder', async () => {
    mockLoad.mockResolvedValue({ kind: 'degraded', parts })
    await expect(DatePage(props)).rejects.toBeInstanceOf(DateUnavailableError)
  })

  it('throws from generateMetadata instead of emitting robots noindex', async () => {
    mockLoad.mockResolvedValue({ kind: 'degraded', parts })
    await expect(generateMetadata(props)).rejects.toBeInstanceOf(DateUnavailableError)
  })
})
