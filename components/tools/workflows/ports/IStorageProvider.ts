import { readCachedJSON, writeCachedJSON, type CacheWriteResult } from '../../../../utils/localCache';

export interface IKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface IJsonCacheStorage {
  readJSON<T>(key: string): T | null;
  writeJSON(key: string, value: unknown): CacheWriteResult;
}

export class InMemoryStorageAdapter implements IKeyValueStorage, IJsonCacheStorage {
  private readonly store = new Map<string, string>();

  public getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  public setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  public removeItem(key: string): void {
    this.store.delete(key);
  }

  public readJSON<T>(key: string): T | null {
    const raw = this.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  public writeJSON(key: string, value: unknown): CacheWriteResult {
    try {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) {
        return { ok: false, error: 'sérialisation impossible : valeur JSON vide' };
      }
      this.setItem(key, serialized);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export class BrowserStorageAdapter implements IKeyValueStorage, IJsonCacheStorage {
  private readonly fallback = new InMemoryStorageAdapter();

  private get browserLocalStorage(): Storage | null {
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch {
      // ignore restricted storage contexts
    }
    return null;
  }

  public getItem(key: string): string | null {
    const ls = this.browserLocalStorage;
    if (!ls) return this.fallback.getItem(key);
    try {
      return ls.getItem(key);
    } catch {
      return this.fallback.getItem(key);
    }
  }

  public setItem(key: string, value: string): void {
    const ls = this.browserLocalStorage;
    if (!ls) {
      this.fallback.setItem(key, value);
      return;
    }
    try {
      ls.setItem(key, value);
    } catch {
      // ignore quota / private-mode storage errors
    }
  }

  public removeItem(key: string): void {
    const ls = this.browserLocalStorage;
    if (!ls) {
      this.fallback.removeItem(key);
      return;
    }
    try {
      ls.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }

  public readJSON<T>(key: string): T | null {
    if (!this.browserLocalStorage) {
      return this.fallback.readJSON<T>(key);
    }
    return readCachedJSON<T>(key);
  }

  public writeJSON(key: string, value: unknown): CacheWriteResult {
    if (!this.browserLocalStorage) {
      return this.fallback.writeJSON(key, value);
    }
    return writeCachedJSON(key, value);
  }
}

export const defaultBrowserStorage = new BrowserStorageAdapter();
