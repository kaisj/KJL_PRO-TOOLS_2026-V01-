import { CADService } from '../bridge';

export interface PreviewData {
  svg: string;
  originX: number;
  originY: number;
  entityCount: number;
  truncated: boolean;
  source?: string;
}

type Listener = (entry: PreviewData | null) => void;

const BLOCK_CACHE = new Map<string, PreviewData>();
const ASSET_CACHE = new Map<string, PreviewData>();

const BLOCK_INFLIGHT = new Map<string, Promise<PreviewData | null>>();
const ASSET_INFLIGHT = new Map<string, Promise<PreviewData | null>>();

interface PendingBlockReq {
  cacheKey: string;
  name: string;
  docKey: string;
  resolve: (val: PreviewData | null) => void;
}

interface PendingAssetReq {
  cacheKey: string;
  key: string;
  id?: string;
  filePath?: string;
  path?: string;
  resolve: (val: PreviewData | null) => void;
}

let blockQueue: PendingBlockReq[] = [];
let assetQueue: PendingAssetReq[] = [];
let blockFlushTimer: ReturnType<typeof setTimeout> | null = null;
let assetFlushTimer: ReturnType<typeof setTimeout> | null = null;

const subscribers = new Set<() => void>();

function normalizeEntry(raw: unknown): PreviewData | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const svg = typeof entry.svg === 'string' ? entry.svg : '';
  if (!svg) return null;
  return {
    svg,
    originX: typeof entry.originX === 'number' ? entry.originX : 50,
    originY: typeof entry.originY === 'number' ? entry.originY : 50,
    entityCount: typeof entry.entityCount === 'number' ? entry.entityCount : 0,
    truncated: Boolean(entry.truncated),
    source: typeof entry.source === 'string' ? entry.source : undefined,
  };
}

export function getCachedBlockPreview(docKey: string, blockName: string): PreviewData | null {
  return BLOCK_CACHE.get(`${docKey}::${blockName}`) ?? null;
}

export function getCachedAssetPreview(assetKey: string): PreviewData | null {
  return ASSET_CACHE.get(assetKey) ?? null;
}

export function invalidateBlockPreviewMemory(blockName?: string): void {
  if (!blockName) {
    BLOCK_CACHE.clear();
  } else {
    const suffix = `::${blockName}`;
    for (const k of [...BLOCK_CACHE.keys()]) {
      if (k.endsWith(suffix)) BLOCK_CACHE.delete(k);
    }
  }
  subscribers.forEach((cb) => cb());
}

export function subscribePreviewInvalidation(cb: () => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

async function flushBlockQueue(): Promise<void> {
  blockFlushTimer = null;
  if (blockQueue.length === 0) return;

  const batch = blockQueue.splice(0, 10);
  if (blockQueue.length > 0) {
    blockFlushTimer = setTimeout(() => void flushBlockQueue(), 30);
  }

  // Group by docKey (normally all belong to the active drawing)
  const docGroups = new Map<string, PendingBlockReq[]>();
  for (const item of batch) {
    const arr = docGroups.get(item.docKey) ?? [];
    arr.push(item);
    docGroups.set(item.docKey, arr);
  }

  for (const [docKey, items] of docGroups.entries()) {
    try {
      const names = [...new Set(items.map((i) => i.name))];
      const res = await CADService.getBlockPreviews(names, {
        docName: docKey || undefined,
      });
      const map = res?.previews ?? {};
      for (const item of items) {
        const normalized = normalizeEntry(map[item.name]);
        if (normalized) {
          BLOCK_CACHE.set(item.cacheKey, normalized);
        }
        item.resolve(normalized);
      }
    } catch {
      for (const item of items) {
        item.resolve(null);
      }
    }
  }
}

async function flushAssetQueue(): Promise<void> {
  assetFlushTimer = null;
  if (assetQueue.length === 0) return;

  const batch = assetQueue.splice(0, 8);
  if (assetQueue.length > 0) {
    assetFlushTimer = setTimeout(() => void flushAssetQueue(), 40);
  }

  try {
    const payload = batch.map((b) => ({
      key: b.key,
      id: b.id,
      filePath: b.filePath,
      path: b.path,
    }));
    const res = await CADService.getAssetPreviews(payload);
    const map = res?.previews ?? {};
    for (const item of batch) {
      const normalized = normalizeEntry(map[item.key]);
      if (normalized) {
        ASSET_CACHE.set(item.cacheKey, normalized);
      }
      item.resolve(normalized);
    }
  } catch {
    for (const item of batch) {
      item.resolve(null);
    }
  }
}

export function requestBlockPreview(
  docKey: string,
  blockName: string,
  forceRefresh = false
): Promise<PreviewData | null> {
  const cleanName = blockName.trim();
  if (!cleanName) return Promise.resolve(null);

  const cacheKey = `${docKey}::${cleanName}`;
  if (!forceRefresh) {
    const cached = BLOCK_CACHE.get(cacheKey);
    if (cached) return Promise.resolve(cached);
  }

  const inflight = BLOCK_INFLIGHT.get(cacheKey);
  if (inflight && !forceRefresh) return inflight;

  const promise = new Promise<PreviewData | null>((resolve) => {
    if (forceRefresh) {
      CADService.getBlockPreviews([cleanName], {
        docName: docKey || undefined,
        forceRefresh: true,
      })
        .then((res) => {
          const normalized = normalizeEntry(res?.previews?.[cleanName]);
          if (normalized) BLOCK_CACHE.set(cacheKey, normalized);
          resolve(normalized);
        })
        .catch(() => resolve(null))
        .finally(() => BLOCK_INFLIGHT.delete(cacheKey));
      return;
    }

    blockQueue.push({
      cacheKey,
      name: cleanName,
      docKey,
      resolve: (val) => {
        BLOCK_INFLIGHT.delete(cacheKey);
        resolve(val);
      },
    });
    if (!blockFlushTimer) {
      blockFlushTimer = setTimeout(() => void flushBlockQueue(), 60);
    }
  });

  BLOCK_INFLIGHT.set(cacheKey, promise);
  return promise;
}

export function requestAssetPreview(asset: {
  key: string;
  id?: string;
  filePath?: string;
  path?: string;
}): Promise<PreviewData | null> {
  const key = asset.key.trim();
  if (!key) return Promise.resolve(null);

  const cached = ASSET_CACHE.get(key);
  if (cached) return Promise.resolve(cached);

  const inflight = ASSET_INFLIGHT.get(key);
  if (inflight) return inflight;

  const promise = new Promise<PreviewData | null>((resolve) => {
    assetQueue.push({
      cacheKey: key,
      key,
      id: asset.id,
      filePath: asset.filePath,
      path: asset.path,
      resolve: (val) => {
        ASSET_INFLIGHT.delete(key);
        resolve(val);
      },
    });
    if (!assetFlushTimer) {
      assetFlushTimer = setTimeout(() => void flushAssetQueue(), 75);
    }
  });

  ASSET_INFLIGHT.set(key, promise);
  return promise;
}

// Unused Listener type silence guard
export type PreviewListener = Listener;
