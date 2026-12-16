export interface TtlCache<Key, Value> {
  get(key: Key): Value | undefined
  set(key: Key, value: Value): void
  delete(key: Key): void
  clear(): void
  readonly size: number
}

interface CacheEntry<Value> {
  value: Value
  expiresAt: number
}

/**
 * Creates an in-memory cache whose entries expire `ttlMs` after they are set. Once it holds
 * `maxEntries`, setting a new key evicts the oldest entry first.
 */
export const createTtlCache = <Key, Value>({
  ttlMs,
  maxEntries,
}: {
  ttlMs: number
  maxEntries: number
}): TtlCache<Key, Value> => {
  const entries = new Map<Key, CacheEntry<Value>>()

  return {
    get: (key: Key): Value | undefined => {
      const entry = entries.get(key)
      if (!entry) return undefined
      if (entry.expiresAt <= Date.now()) {
        entries.delete(key)

        return undefined
      }

      return entry.value
    },

    set: (key: Key, value: Value): void => {
      entries.delete(key)
      while (entries.size >= maxEntries) {
        const oldestKey = entries.keys().next()
        if (oldestKey.done) break
        entries.delete(oldestKey.value)
      }
      entries.set(key, { value, expiresAt: Date.now() + ttlMs })
    },

    delete: (key: Key): void => {
      entries.delete(key)
    },

    clear: (): void => entries.clear(),

    get size(): number {
      return entries.size
    },
  }
}
