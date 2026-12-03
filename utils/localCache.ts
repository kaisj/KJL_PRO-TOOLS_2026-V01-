/**
 * Safe localStorage helpers for CAD caches.
 *
 * AutoCAD data (block definitions, layer lists, insertion points) can be very
 * large. A raw localStorage.setItem() throws QuotaExceededError, which used to
 * crash React effects. Every cache write now goes through these helpers:
 *  - oversized payloads are rejected explicitly (never silently truncated),
 *  - on quota exhaustion the oldest KJL caches are evicted and the write is
 *    retried once,
 *  - failures are reported to the caller so the UI can display a real error.
 */

const CACHE_PREFIX = 'kjl_';
const MAX_ENTRY_CHARS = 1_500_000;

export interface CacheWriteResult {
  ok: boolean;
  error?: string;
  evicted?: string[];
}

export function readCachedJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[localCache] lecture impossible (${key})`, err);
    return null;
  }
}

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return 'quota localStorage dépassé';
  }
  return err instanceof Error ? err.message : String(err);
}

/** Removes KJL cache entries larger than 1 MB (legacy full-CAD datasets). */
export function pruneOversizedCache(): string[] {
  const removed: string[] = [];
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CACHE_PREFIX)) continue;
      const value = localStorage.getItem(key) || '';
      if (value.length > MAX_ENTRY_CHARS) {
        localStorage.removeItem(key);
        removed.push(key);
      }
    }
  } catch (err) {
    console.warn('[localCache] nettoyage impossible', err);
  }
  return removed;
}

export function writeCachedJSON(key: string, value: unknown): CacheWriteResult {
  let serialized: string;
  try {
    if (Array.isArray(value)) {
      // Reject oversized CAD result arrays before building a full JSON string.
      const parts: string[] = [];
      let serializedLength = 2;
      for (let index = 0; index < value.length; index++) {
        const part = JSON.stringify(value[index]) ?? 'null';
        serializedLength += part.length + (index > 0 ? 1 : 0);
        if (serializedLength > MAX_ENTRY_CHARS) {
          return {
            ok: false,
            error: `cache local trop volumineux (limite ${(MAX_ENTRY_CHARS / 1_000_000).toFixed(1)} Mo). Données non enregistrées.`
          };
        }
        parts.push(part);
      }
      serialized = `[${parts.join(',')}]`;
    } else {
      const result = JSON.stringify(value);
      if (result === undefined) {
        return { ok: false, error: 'sérialisation impossible : valeur JSON vide' };
      }
      serialized = result;
    }
  } catch (err) {
    return { ok: false, error: `sérialisation impossible : ${describeError(err)}` };
  }

  if (serialized.length > MAX_ENTRY_CHARS) {
    return {
      ok: false,
      error: `cache local trop volumineux (${(serialized.length / 1_000_000).toFixed(1)} Mo). Données non enregistrées.`
    };
  }

  try {
    localStorage.setItem(key, serialized);
    return { ok: true };
  } catch (err) {
    const reason = describeError(err);
    const evicted: string[] = [];

    // Free space by dropping the oldest KJL caches (preferences use a
    // different prefix and are never touched). localStorage.key() returns
    // keys in insertion order on all modern browsers.
    try {
      const candidates: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const oldKey = localStorage.key(i);
        if (oldKey && oldKey.startsWith(CACHE_PREFIX) && oldKey !== key) {
          candidates.push(oldKey);
        }
      }
      for (const oldKey of candidates) {
        localStorage.removeItem(oldKey);
        evicted.push(oldKey);
        try {
          localStorage.setItem(key, serialized);
          return { ok: true, evicted };
        } catch {
          // Keep evicting until the write succeeds or no cache remains.
        }
      }
    } catch (evictErr) {
      console.warn('[localCache] éviction impossible', evictErr);
    }

    return { ok: false, error: `écriture impossible (${reason})`, evicted };
  }
}
