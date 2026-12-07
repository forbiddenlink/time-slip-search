/** @jest-environment node */
import { describe, it, expect } from '@jest/globals'
import { createBeforeSend, createOutageLimiter, OUTAGE_ERROR_TYPE } from '../src/lib/sentry-outage-limiter'

const outage = { exception: { values: [{ type: OUTAGE_ERROR_TYPE }] } }
const other = { exception: { values: [{ type: 'TypeError' }] } }

describe('createOutageLimiter', () => {
  it('allows one report per interval', () => {
    let t = 1_000_000
    const allow = createOutageLimiter(60_000, () => t)
    expect(allow()).toBe(true)
    t += 59_999
    expect(allow()).toBe(false)
    t += 1
    expect(allow()).toBe(true)
  })
})

describe('createBeforeSend', () => {
  it('lets the first outage event through and drops the rest in the window', () => {
    const beforeSend = createBeforeSend(createOutageLimiter(60_000, () => 5))
    expect(beforeSend(outage)).toBe(outage)
    expect(beforeSend(outage)).toBeNull()
    expect(beforeSend(outage)).toBeNull()
  })

  it('never drops other errors, even while the outage is limited', () => {
    const beforeSend = createBeforeSend(createOutageLimiter(60_000, () => 5))
    beforeSend(outage)
    for (let i = 0; i < 50; i++) expect(beforeSend(other)).toBe(other)
    expect(beforeSend({})).toEqual({})
  })
})
