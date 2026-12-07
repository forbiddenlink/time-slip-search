/** @jest-environment node */
import { describe, it, expect } from '@jest/globals'
import {
  BLOCKED_COOLDOWN_MS,
  TRANSIENT_COOLDOWN_MS,
  createBudget,
  createCircuitBreaker,
  isBlockedOrQuotaError,
} from '../src/lib/algolia-breaker'

describe('isBlockedOrQuotaError', () => {
  it('recognises blocked app, auth and quota failures', () => {
    expect(isBlockedOrQuotaError(new Error('application is blocked'))).toBe(true)
    expect(isBlockedOrQuotaError({ status: 403 })).toBe(true)
    expect(isBlockedOrQuotaError({ status: 429 })).toBe(true)
  })
  it('does not classify other failures as blocked', () => {
    expect(isBlockedOrQuotaError({ status: 503 })).toBe(false)
    expect(isBlockedOrQuotaError(new Error('socket hang up'))).toBe(false)
    expect(isBlockedOrQuotaError(null)).toBe(false)
  })
})

describe('createCircuitBreaker', () => {
  it('stays open for the blocked cooldown, then closes', () => {
    let t = 0
    const b = createCircuitBreaker(() => t)
    expect(b.isOpen()).toBe(false)
    b.trip(new Error('application is blocked'))
    expect(b.isOpen()).toBe(true)
    t = BLOCKED_COOLDOWN_MS - 1
    expect(b.isOpen()).toBe(true)
    t = BLOCKED_COOLDOWN_MS
    expect(b.isOpen()).toBe(false)
  })
  it('uses a short cooldown for transient failures', () => {
    let t = 0
    const b = createCircuitBreaker(() => t)
    b.trip(new Error('socket hang up'))
    t = TRANSIENT_COOLDOWN_MS
    expect(b.isOpen()).toBe(false)
  })
})

describe('createBudget', () => {
  it('allows max calls per window and refills in the next window', () => {
    let t = 0
    const take = createBudget(2, 1000, () => t)
    expect([take(), take(), take()]).toEqual([true, true, false])
    t = 1000
    expect(take()).toBe(true)
  })
})
