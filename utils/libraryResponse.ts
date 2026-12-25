import type { BrowseFsResponse } from '../bridge/types';

export interface NormalizedAsset {
  id: string;
  name: string;
  path: string;
  fullPath?: string;
  relativePath?: string;
  storageKey?: string;
  libraryId?: string;
  libraryName?: string;
  tags: string[];
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  mainCategory?: string;
  size?: string;
  modified?: string;
  isFavorite?: boolean;
  relativeDir?: string;
  hash?: string;
  [key: string]: unknown;
}

export const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {};

export const responseArray = (value: unknown, ...keys: string[]): any[] => {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of keys) {
    if (Array.isArray(record[key])) return record[key];
  }
  return [];
};

export const normalizeAsset = (value: unknown, index = 0): NormalizedAsset => {
  const raw = asRecord(value);
  const path = String(raw.path || raw.fullPath || raw.filePath || '');
  const name = String(raw.name || raw.filename || path.split(/[\\/]/).pop() || `Fichier ${index + 1}`);
  const rawExtension = String(raw.extension || name.match(/\.[^./\\]+$/)?.[0] || '').toLowerCase();
  const extension = rawExtension && !rawExtension.startsWith('.') ? `.${rawExtension}` : rawExtension;
  const attributes = Object.fromEntries(
    Object.entries(asRecord(raw.attributes)).map(([key, value]) => [key, String(value ?? '')])
  );
  return {
    ...raw,
    id: String(raw.id || path || name || `asset-${index}`),
    name,
    path,
    attributes,
    size: raw.size === undefined || raw.size === null ? undefined : String(raw.sizeFormatted || raw.size),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag: unknown): tag is string => typeof tag === 'string') : [],
    extension,
  };
};

export const normalizeAssets = (value: unknown, ...keys: string[]): NormalizedAsset[] =>
  responseArray(value, ...keys).map((item, index) => normalizeAsset(item, index));

export const normalizeCollections = (value: unknown): Record<string, string[]> => {
  const raw = asRecord(value);
  return Object.fromEntries(
    Object.entries(raw).map(([name, paths]) => [
      name,
      Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string') : [],
    ])
  );
};

const parentFolderPath = (path: string): string => {
  if (!path) return '';
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^[A-Za-z]:$/.test(normalized) || /^\/\/[^/]+\/[^/]+$/.test(normalized) || normalized === '') return '';
  const separatorIndex = normalized.lastIndexOf('/');
  if (separatorIndex < 0) return '';
  const parent = normalized.slice(0, separatorIndex) || '/';
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
};

export const normalizeBrowseFsResponse = (value: unknown, pathHint: string): BrowseFsResponse => {
  const raw = asRecord(value);
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  const currentPath = String(raw.currentPath || raw.path || pathHint || '');
  const directories = Array.isArray(raw.directories)
    ? raw.directories
    : entries.filter((entry: any) => entry && (entry.isDir === true || entry.isDirectory === true || entry.type === 'directory'));
  const files = Array.isArray(raw.files)
    ? raw.files
    : entries.filter((entry: any) => entry && !(entry.isDir === true || entry.isDirectory === true || entry.type === 'directory'));
  const normalizePlaces = (places: unknown) => Array.isArray(places)
    ? places.filter((place) => place && typeof place === 'object' && typeof (place as any).path === 'string')
      .map((place) => ({ name: String((place as any).name || (place as any).path), path: (place as any).path }))
    : [];
  return {
    success: raw.success !== false,
    currentPath,
    parentPath: String(raw.parentPath || parentFolderPath(currentPath)),
    quickPlaces: normalizePlaces(raw.quickPlaces),
    drives: normalizePlaces(raw.drives),
    directories: directories.filter((entry: any) => entry && typeof entry === 'object' && typeof entry.path === 'string')
      .map((entry: any) => ({ name: String(entry.name || entry.path), path: entry.path })),
    files: files.filter((entry: any) => entry && typeof entry === 'object' && typeof entry.path === 'string')
      .map((entry: any) => ({ name: String(entry.name || entry.path), path: entry.path })),
  };
};
