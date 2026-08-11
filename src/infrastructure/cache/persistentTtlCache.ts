/**
 * localStorage-backed TTL cache (same semantics as the in-memory createTtlCache
 * but entries survive reloads, so an already-consulted team never re-hits the
 * upstream API). All entries are serialized into a single storage key as
 * `{ [key]: { value, expiresAt } }`; every read/write persists the full map.
 * Storage is injected (guía §12) and corrupt payloads degrade to an empty map
 * without throwing, mirroring the defensive historyRepository boundary.
 */
import type { TtlCache } from './ttlCache'

export const DEFAULT_PERSISTENT_CACHE_KEY = 'predictionCache'

interface CacheEntry {
  value: unknown
  expiresAt: number
}

export type PersistentCacheRecord = Record<string, CacheEntry>

/** Defensive guard: only well-shaped entries from storage are trusted. */
function isCacheEntry(value: unknown): value is CacheEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return 'value' in entry && typeof entry.expiresAt === 'number'
}

export function createPersistentTtlCache(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  now: () => number = Date.now,
  storageKey: string = DEFAULT_PERSISTENT_CACHE_KEY,
): TtlCache {
  function readRecord(): PersistentCacheRecord {
    const raw = storage.getItem(storageKey)
    if (raw === null) return {}
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return {}
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const record: PersistentCacheRecord = {}
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isCacheEntry(entry)) record[key] = entry
    }
    return record
  }

  function writeRecord(record: PersistentCacheRecord): void {
    storage.setItem(storageKey, JSON.stringify(record))
  }

  return {
    get<T>(key: string): T | undefined {
      const record = readRecord()
      const entry = record[key]
      if (entry === undefined) return undefined
      if (entry.expiresAt <= now()) {
        delete record[key]
        writeRecord(record)
        return undefined
      }
      return entry.value as T
    },
    set<T>(key: string, value: T, ttlMs: number): void {
      const record = readRecord()
      record[key] = { value, expiresAt: now() + ttlMs }
      writeRecord(record)
    },
  }
}
