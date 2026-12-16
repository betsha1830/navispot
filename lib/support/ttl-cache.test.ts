import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTtlCache } from './ttl-cache'

describe('createTtlCache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns a value set before it expires', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 10 })

    cache.set('answer', 42)
    vi.advanceTimersByTime(999)

    expect(cache.get('answer')).toBe(42)
  })

  it('forgets a value once its time to live has passed', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 10 })

    cache.set('answer', 42)
    vi.advanceTimersByTime(1000)

    expect(cache.get('answer')).toBeUndefined()
  })

  it('evicts the oldest entry when full', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 2 })

    cache.set('first', 1)
    cache.set('second', 2)
    cache.set('third', 3)

    expect([cache.get('first'), cache.get('second'), cache.get('third')]).toEqual([undefined, 2, 3])
  })

  it('never holds more than the maximum number of entries', () => {
    const cache = createTtlCache<number, number>({ ttlMs: 1000, maxEntries: 3 })

    Array.from({ length: 10 }, (_, index) => cache.set(index, index))

    expect(cache.size).toBe(3)
  })

  it('treats setting an existing key as the newest entry', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 2 })

    cache.set('first', 1)
    cache.set('second', 2)
    cache.set('first', 10)
    cache.set('third', 3)

    expect([cache.get('first'), cache.get('second')]).toEqual([10, undefined])
  })

  it('forgets every entry when cleared', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 10 })
    cache.set('first', 1)
    cache.set('second', 2)

    cache.clear()

    expect(cache.size).toBe(0)
  })

  it('forgets a deleted entry', () => {
    const cache = createTtlCache<string, number>({ ttlMs: 1000, maxEntries: 10 })
    cache.set('first', 1)

    cache.delete('first')

    expect(cache.get('first')).toBeUndefined()
  })
})
