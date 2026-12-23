import { CADService } from '../bridge.ts';
import type { InstalledAutoCADVersion } from '../bridge.ts';
import { fetchWithApiToken } from '../bridge/HttpTransportClient';

function getApiBase(): string {
  if (typeof window === 'undefined') return '';
  const isViteDev =
    typeof import.meta !== 'undefined' &&
    Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  return isViteDev ? '' : window.location.origin;
}

async function postJson<T>(endpoint: string, payload: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchWithApiToken(`${getApiBase()}/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      if (res.status === 404) {
        throw new Error(
          `Endpoint /api/${endpoint} introuvable (redémarrez « npm run dev » pour charger le backend Python mis à jour).`
        );
      }
      const errRecord =
        parsed && typeof parsed === 'object' ? (parsed as { error?: unknown; message?: unknown }) : {};
      throw new Error(
        String(errRecord.error || errRecord.message || '') || `HTTP ${res.status}`
      );
    }
    return (parsed ?? {}) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchInstalledAutoCADVersions(): Promise<{
  success: boolean;
  platform: string;
  versions: InstalledAutoCADVersion[];
  error?: string;
}> {
  const maybeFn = (CADService as unknown as Record<string, unknown>)?.getInstalledAutoCADVersions;
  if (typeof maybeFn === 'function') {
    return (maybeFn as () => ReturnType<typeof fetchInstalledAutoCADVersions>).call(CADService);
  }
  return postJson('autocad_versions', {});
}

export async function launchInstalledAutoCAD(versionId: string): Promise<{
  success: boolean;
  action: 'launched' | 'focused';
  bridgeConnected?: boolean;
  switchedInstance?: import('../bridge.ts').CADInstanceInfo;
  pid?: number;
  version: InstalledAutoCADVersion;
  error?: string;
}> {
  const maybeFn = (CADService as unknown as Record<string, unknown>)?.launchAutoCAD;
  if (typeof maybeFn === 'function') {
    return (maybeFn as (id: string) => ReturnType<typeof launchInstalledAutoCAD>).call(CADService, versionId);
  }
  return postJson('launch_autocad', { versionId });
}
