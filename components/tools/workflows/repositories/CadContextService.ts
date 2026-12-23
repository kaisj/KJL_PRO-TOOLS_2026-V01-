import { CADService } from '../../../../bridge';
import { workspaceStore } from '../../../../utils/workspaceStore';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import type { ICadGateway } from '../ports/ICadGateway';
import {
  defaultBrowserStorage,
  type IJsonCacheStorage,
} from '../ports/IStorageProvider';

export interface HydratedCadContext {
  layers: SelectableLayerItem[];
  blocks: SelectableBlockItem[];
  linetypes: string[];
}

export interface IWorkspaceContextStore {
  getState(): { cadFileName: string };
  getSection(key: 'layers' | 'blockCounter' | 'linetypes'): unknown;
  updateSection(
    key: 'layers' | 'blockCounter' | 'linetypes',
    data: unknown,
    cadFileName?: string
  ): void;
}

export class CadContextService {
  private readonly cadGateway: ICadGateway;
  private readonly jsonStorage: IJsonCacheStorage;
  private readonly workspace: IWorkspaceContextStore;

  constructor(
    cadGateway: ICadGateway = CADService,
    jsonStorage: IJsonCacheStorage = defaultBrowserStorage,
    workspace: IWorkspaceContextStore = workspaceStore
  ) {
    this.cadGateway = cadGateway;
    this.jsonStorage = jsonStorage;
    this.workspace = workspace;
  }

  public normalizeLayers(raw: unknown): SelectableLayerItem[] {
    if (!Array.isArray(raw)) return [];
    const out: SelectableLayerItem[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        out.push({ name: item.trim(), color: '7', visible: true });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const name = String(rec.name ?? '').trim();
        if (!name) continue;
        out.push({
          name,
          color: rec.color !== undefined ? String(rec.color) : '7',
          linetype: typeof rec.linetype === 'string' ? rec.linetype : undefined,
          visible: rec.visible !== false,
          isFrozen: Boolean(rec.isFrozen),
        });
      }
    }
    return out;
  }

  public normalizeBlocks(raw: unknown): SelectableBlockItem[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object')
      .map((b) => ({
        name: String(b.name || b.blockName || '').trim(),
        count: typeof b.count === 'number' ? b.count : undefined,
        type: typeof b.type === 'string' ? b.type : undefined,
      }))
      .filter((b) => Boolean(b.name));
  }

  public hydrateFromCache(activeFile: string): HydratedCadContext {
    const cacheSuffix = activeFile || 'default';
    const wsState = this.workspace.getState();
    const matchesWs = !activeFile || wsState.cadFileName === activeFile;

    const layersData =
      (matchesWs ? this.workspace.getSection('layers') : undefined) ??
      this.jsonStorage.readJSON<unknown[]>(`kjl_opt_layers_${cacheSuffix}`);
    const blocksData =
      (matchesWs ? this.workspace.getSection('blockCounter') : undefined) ??
      this.jsonStorage.readJSON<unknown[]>(`kjl_opt_block_list_${cacheSuffix}`);
    const wsLinetypes = matchesWs ? this.workspace.getSection('linetypes') : undefined;

    const linetypes =
      Array.isArray(wsLinetypes) && wsLinetypes.length > 0
        ? Array.from(
            new Set([
              'ByLayer',
              'ByBlock',
              ...wsLinetypes.filter((lt): lt is string => typeof lt === 'string' && lt.trim().length > 0),
            ])
          )
        : ['ByLayer', 'ByBlock', 'Continuous'];

    return {
      layers: this.normalizeLayers(layersData),
      blocks: this.normalizeBlocks(blocksData),
      linetypes,
    };
  }

  public async refreshLayersAndLinetypes(activeFile: string): Promise<{
    layers: SelectableLayerItem[];
    linetypes?: string[];
  }> {
    const cacheSuffix = activeFile || 'default';
    const [layersRaw, linetypesRaw] = await Promise.all([
      this.cadGateway.fetchLayers(),
      this.cadGateway.getLinetypes().catch((): unknown[] => []),
    ]);
    const layers = this.normalizeLayers(layersRaw);
    if (Array.isArray(layersRaw) && layersRaw.length > 0) {
      this.jsonStorage.writeJSON(`kjl_opt_layers_${cacheSuffix}`, layersRaw);
      this.workspace.updateSection('layers', layersRaw, activeFile);
    }
    let linetypes: string[] | undefined;
    if (Array.isArray(linetypesRaw) && linetypesRaw.length > 0) {
      const clean = linetypesRaw.filter(
        (lt): lt is string => typeof lt === 'string' && lt.trim().length > 0
      );
      linetypes = Array.from(new Set(['ByLayer', 'ByBlock', ...clean]));
      this.workspace.updateSection('linetypes', clean, activeFile);
    }
    return { layers, linetypes };
  }

  public async refreshBlocks(activeFile: string): Promise<SelectableBlockItem[]> {
    const cacheSuffix = activeFile || 'default';
    const res = await this.cadGateway.scanBlocks({ includeXrefs: false });
    const list = Array.isArray(res) ? res : Array.isArray(res?.blocks) ? res.blocks : [];
    const blocks = this.normalizeBlocks(list);
    if (list.length > 0) {
      this.jsonStorage.writeJSON(`kjl_opt_block_list_${cacheSuffix}`, list);
      this.workspace.updateSection('blockCounter', list, activeFile);
    }
    return blocks;
  }
}

export const cadContextService = new CadContextService();
