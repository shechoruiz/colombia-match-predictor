/**
 * Tests for the persistent TTL cache (design D5 + reload-survival): entries are
 * JSON-serialized under one storage key and restored by a new instance sharing
 * that storage, expire by injected clock, degrade to undefined on corrupt
 * payloads, and honor a custom storage key. No real localStorage involved.
 */
import { describe, expect, it } from 'vitest'
import { createPersistentTtlCache, DEFAULT_PERSISTENT_CACHE_KEY } from './persistentTtlCache'

function fakeStorage(): {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  data: Map<string, string>
} {
  const data = new Map<string, string>()
  return {
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value)
      },
    },
    data,
  }
}

describe('createPersistentTtlCache', () => {
  it('persists entries across cache instances sharing the same storage', () => {
    const { storage } = fakeStorage()
    const first = createPersistentTtlCache(storage, () => 1_000)
    first.set('teams', { id: '2893' }, 10_000)

    const second = createPersistentTtlCache(storage, () => 2_000)
    expect(second.get<{ id: string }>('teams')).toEqual({ id: '2893' })
  })

  it('serves a fresh entry inside its TTL window', () => {
    const { storage } = fakeStorage()
    const cache = createPersistentTtlCache(storage, () => 1_000)
    cache.set('teams', 42, 100)
    expect(cache.get<number>('teams')).toBe(42)
  })

  it('returns undefined once the entry expires and prunes it from storage', () => {
    let clock = 0
    const { storage, data } = fakeStorage()
    const cache = createPersistentTtlCache(storage, () => clock)
    cache.set('teams', 42, 100)
    clock = 101
    expect(cache.get<number>('teams')).toBeUndefined()
    expect(data.get(DEFAULT_PERSISTENT_CACHE_KEY)).not.toContain('teams')
  })

  it('returns undefined for an unknown key', () => {
    const { storage } = fakeStorage()
    const cache = createPersistentTtlCache(storage)
    expect(cache.get<number>('missing')).toBeUndefined()
  })

  it('returns undefined when stored JSON is corrupt', () => {
    const { storage } = fakeStorage()
    storage.setItem(DEFAULT_PERSISTENT_CACHE_KEY, 'not-json{')
    const cache = createPersistentTtlCache(storage)
    expect(cache.get<number>('teams')).toBeUndefined()
  })

  it('drops malformed entries but keeps well-shaped ones', () => {
    const { storage } = fakeStorage()
    storage.setItem(
      DEFAULT_PERSISTENT_CACHE_KEY,
      JSON.stringify({ good: { value: 1, expiresAt: 999 }, bad: 'x' }),
    )
    const cache = createPersistentTtlCache(storage, () => 0)
    expect(cache.get<number>('good')).toBe(1)
    expect(cache.get<number>('bad')).toBeUndefined()
  })

  it('isolates entries under a custom storage key', () => {
    const { storage, data } = fakeStorage()
    const cache = createPersistentTtlCache(storage, () => 0, 'custom-key')
    cache.set('a', 1, 100)
    expect(data.get('custom-key')).toContain('a')
    expect(data.has(DEFAULT_PERSISTENT_CACHE_KEY)).toBe(false)
  })
})
