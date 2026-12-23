import { CADService } from '../bridge';
import { readCachedJSON, writeCachedJSON } from './localCache';

export interface WorkspaceSections {
  blockCounter?: unknown[];
  layers?: unknown[];
  linetypes?: string[];
  blockDefinitions?: unknown[];
  blockInsertionPoints?: Record<string, unknown>;
  polyline?: { coords?: Array<{ x: number; y: number; z?: number }>; [key: string]: unknown };
  polylineTakeoff?: unknown[];
  polylineSettings?: unknown;
}

export interface KJLWorkspaceSnapshot {
  version: 1;
  workspaceId?: string;
  projectName: string;
  cadFileName: string;
  cadFilePath: string;
  projectFilePath?: string;
  savedAt: string;
  data: WorkspaceSections;
}

export interface WorkspaceIndexEntry {
  id: string;
  projectName: string;
  cadFileName: string;
  cadFilePath: string;
  targetPath?: string;
  savedAt: string;
  stats?: {
    blocks?: number;
    layers?: number;
    blockDefs?: number;
    polylineVertices?: number;
    takeoffLayers?: number;
  };
}

export interface WorkspaceStoreState {
  workspaceId: string;
  projectName: string;
  cadFileName: string;
  cadFilePath: string;
  projectFilePath: string;
  lastSavedAt: string | null;
  isDirty: boolean;
  isSaving: boolean;
  isManualOffline: boolean;
  recentWorkspaces: WorkspaceIndexEntry[];
}

const LAST_WORKSPACE_KEY = 'kjl_meta_last_workspace';

class WorkspaceManager {
  private state: WorkspaceStoreState = {
    workspaceId: '',
    projectName: 'Projet sans titre',
    cadFileName: '',
    cadFilePath: '',
    projectFilePath: '',
    lastSavedAt: null,
    isDirty: false,
    isSaving: false,
    isManualOffline: false,
    recentWorkspaces: [],
  };

  private sections: WorkspaceSections = {};
  private subscribers = new Set<(state: WorkspaceStoreState) => void>();
  private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private activeLoadKey = '';
  private selectedBlocksInfo: { names: string[]; activeBlock: string | null; file: string } = {
    names: [],
    activeBlock: null,
    file: '',
  };

  public subscribe(cb: (state: WorkspaceStoreState) => void): () => void {
    this.subscribers.add(cb);
    cb({ ...this.state });
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private emit() {
    const snap = { ...this.state };
    this.subscribers.forEach((cb) => cb(snap));
  }

  public getState(): WorkspaceStoreState {
    return { ...this.state };
  }

  public getSection<K extends keyof WorkspaceSections>(key: K): WorkspaceSections[K] | undefined {
    return this.sections[key];
  }

  public setSelectedBlocks(names: string[], activeBlock: string | null, file: string = '') {
    this.selectedBlocksInfo = {
      names: Array.from(new Set(names.filter(Boolean))),
      activeBlock: activeBlock || null,
      file: file || '',
    };
    window.dispatchEvent(
      new CustomEvent('kjl-block-selection-sync', {
        detail: { ...this.selectedBlocksInfo },
      })
    );
  }

  public getSelectedBlocks() {
    return {
      names: [...this.selectedBlocksInfo.names],
      activeBlock: this.selectedBlocksInfo.activeBlock,
      file: this.selectedBlocksInfo.file,
    };
  }

  private hasAnyData(): boolean {
    const d = this.sections;
    return Boolean(
      (Array.isArray(d.blockCounter) && d.blockCounter.length > 0) ||
        (Array.isArray(d.layers) && d.layers.length > 0) ||
        (Array.isArray(d.blockDefinitions) && d.blockDefinitions.length > 0) ||
        (d.blockInsertionPoints && Object.keys(d.blockInsertionPoints).length > 0) ||
        (d.polyline && Array.isArray(d.polyline.coords) && d.polyline.coords.length > 0) ||
        (Array.isArray(d.polylineTakeoff) && d.polylineTakeoff.length > 0)
    );
  }

  private mirrorToLocalCache(fileKey: string, sections: WorkspaceSections) {
    const suffix = fileKey || 'default';
    if (Array.isArray(sections.blockCounter) && sections.blockCounter.length > 0) {
      writeCachedJSON(`kjl_opt_block_list_${suffix}`, sections.blockCounter);
    }
    if (Array.isArray(sections.layers) && sections.layers.length > 0) {
      writeCachedJSON(`kjl_opt_layers_${suffix}`, sections.layers);
    }
    if (Array.isArray(sections.blockDefinitions) && sections.blockDefinitions.length > 0) {
      writeCachedJSON(`kjl_opt_block_defs_${suffix}`, sections.blockDefinitions);
    }
    if (sections.blockInsertionPoints && Object.keys(sections.blockInsertionPoints).length > 0) {
      writeCachedJSON(`kjl_opt_block_insertions_${suffix}`, sections.blockInsertionPoints);
    }
    if (sections.polyline) {
      writeCachedJSON(`kjl_opt_polyline_${suffix}`, sections.polyline);
    }
    if (sections.polylineSettings) {
      writeCachedJSON(`kjl_opt_polyline_settings_${suffix}`, sections.polylineSettings);
    }
    if (Array.isArray(sections.polylineTakeoff)) {
      writeCachedJSON(`kjl_opt_polyline_takeoff_${suffix}`, sections.polylineTakeoff);
    }
  }

  private readFallbackFromLocalCache(fileKey: string): WorkspaceSections {
    const suffix = fileKey || 'default';
    const out: WorkspaceSections = {};
    const bc = readCachedJSON<Record<string, unknown>[]>(`kjl_opt_block_list_${suffix}`);
    if (Array.isArray(bc) && bc.length > 0) out.blockCounter = bc;
    const layers = readCachedJSON<Record<string, unknown>[]>(`kjl_opt_layers_${suffix}`);
    if (Array.isArray(layers) && layers.length > 0) out.layers = layers;
    const defs = readCachedJSON<Record<string, unknown>[]>(`kjl_opt_block_defs_${suffix}`);
    if (Array.isArray(defs) && defs.length > 0) out.blockDefinitions = defs;
    const ins = readCachedJSON<Record<string, unknown>>(`kjl_opt_block_insertions_${suffix}`);
    if (ins && typeof ins === 'object') out.blockInsertionPoints = ins;
    const poly = readCachedJSON<WorkspaceSections['polyline']>(`kjl_opt_polyline_${suffix}`);
    if (poly && typeof poly === 'object') out.polyline = poly;
    const settings = readCachedJSON<unknown>(`kjl_opt_polyline_settings_${suffix}`);
    if (settings && typeof settings === 'object') out.polylineSettings = settings;
    const takeoff = readCachedJSON<Record<string, unknown>[]>(`kjl_opt_polyline_takeoff_${suffix}`);
    if (Array.isArray(takeoff) && takeoff.length > 0) out.polylineTakeoff = takeoff;
    return out;
  }

  private rememberLastWorkspace() {
    try {
      localStorage.setItem(
        LAST_WORKSPACE_KEY,
        JSON.stringify({
          workspaceId: this.state.workspaceId,
          cadFileName: this.state.cadFileName,
          cadFilePath: this.state.cadFilePath,
          projectFilePath: this.state.projectFilePath,
        })
      );
    } catch {
      // Ignore storage error
    }
  }

  public async refreshRecentList(): Promise<WorkspaceIndexEntry[]> {
    try {
      const res = await CADService.listWorkspaces();
      const list = Array.isArray(res?.workspaces) ? res.workspaces : [];
      this.state.recentWorkspaces = list;
      this.emit();
      return list;
    } catch {
      return this.state.recentWorkspaces;
    }
  }

  public updateSection<K extends keyof WorkspaceSections>(
    section: K,
    value: WorkspaceSections[K],
    activeFileKey: string
  ) {
    this.sections[section] = value;

    const suffix = activeFileKey || this.state.cadFileName || 'default';
    if (section === 'blockCounter') writeCachedJSON(`kjl_opt_block_list_${suffix}`, value);
    if (section === 'layers') writeCachedJSON(`kjl_opt_layers_${suffix}`, value);
    if (section === 'blockDefinitions') writeCachedJSON(`kjl_opt_block_defs_${suffix}`, value);
    if (section === 'blockInsertionPoints') writeCachedJSON(`kjl_opt_block_insertions_${suffix}`, value);
    if (section === 'polyline') writeCachedJSON(`kjl_opt_polyline_${suffix}`, value);
    if (section === 'polylineSettings') writeCachedJSON(`kjl_opt_polyline_settings_${suffix}`, value);
    if (section === 'polylineTakeoff') writeCachedJSON(`kjl_opt_polyline_takeoff_${suffix}`, value);

    this.state.isDirty = true;
    this.emit();

    if (this.autoSaveTimer) clearTimeout(this.autoSaveTimer);
    if (this.state.cadFileName || this.state.projectFilePath || this.hasAnyData()) {
      this.autoSaveTimer = setTimeout(() => {
        this.saveNow({ silent: true }).catch(() => {
          // Silent background save retry on next change or manual save
        });
      }, 1200);
    }
  }

  public async loadForCadDrawing(cadFileName: string, cadFilePath: string) {
    const cleanName = (cadFileName || '').trim();
    const cleanPath = (cadFilePath || '').trim();
    const key = `${cleanPath.toLowerCase()}::${cleanName.toLowerCase()}`;
    if (!cleanName) return;
    if (this.activeLoadKey === key && !this.state.isManualOffline) return;

    this.activeLoadKey = key;
    this.state.cadFileName = cleanName;
    this.state.cadFilePath = cleanPath;
    this.state.projectName = cleanName;
    this.state.projectFilePath = '';
    this.state.isManualOffline = false;
    this.state.isDirty = false;
    this.sections = this.readFallbackFromLocalCache(cleanName);
    this.emit();

    try {
      const res = await CADService.loadWorkspace({
        cadFileName: cleanName,
        cadFilePath: cleanPath,
      });
      if (this.activeLoadKey !== key) return;
      if (res?.exists && res?.snapshot) {
        this.applyLoadedSnapshot(res.snapshot, false);
      } else {
        this.rememberLastWorkspace();
        window.dispatchEvent(
          new CustomEvent('kjl-workspace-loaded', {
            detail: {
              cadFileName: cleanName,
              cadFilePath: cleanPath,
              sections: this.sections,
              fromDisk: false,
            },
          })
        );
      }
    } catch {
      window.dispatchEvent(
        new CustomEvent('kjl-workspace-loaded', {
          detail: {
            cadFileName: cleanName,
            cadFilePath: cleanPath,
            sections: this.sections,
            fromDisk: false,
          },
        })
      );
    } finally {
      this.refreshRecentList();
    }
  }

  public async restoreLastSessionIfDisconnected(): Promise<boolean> {
    if (this.state.cadFileName || this.state.isManualOffline) return false;
    await this.refreshRecentList();

    type LastWorkspaceRef = {
      id?: string;
      workspaceId?: string;
      cadFileName?: string;
      cadFilePath?: string;
      filePath?: string;
    };
    let lastRef: LastWorkspaceRef | null = null;
    try {
      const raw = localStorage.getItem(LAST_WORKSPACE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          lastRef = parsed as LastWorkspaceRef;
        }
      }
    } catch {
      lastRef = null;
    }

    const fallbackId = this.state.recentWorkspaces[0]?.id;
    const query = lastRef?.cadFileName || lastRef?.filePath || lastRef?.id
      ? {
          id: lastRef.workspaceId || lastRef.id,
          cadFileName: lastRef.cadFileName,
          cadFilePath: lastRef.cadFilePath,
          filePath: lastRef.filePath,
        }
      : fallbackId
      ? { id: fallbackId }
      : null;

    if (!query) return false;

    try {
      const res = await CADService.loadWorkspace(query);
      if (res?.exists && res?.snapshot) {
        this.applyLoadedSnapshot(res.snapshot, true);
        return true;
      }
    } catch {
      // Ignore if backend not ready yet
    }
    return false;
  }

  private applyLoadedSnapshot(snapshot: KJLWorkspaceSnapshot, manualOffline: boolean) {
    const cadName = snapshot.cadFileName || snapshot.projectName || '';
    const cadPath = snapshot.cadFilePath || '';
    const sections = snapshot.data && typeof snapshot.data === 'object' ? snapshot.data : {};

    this.sections = { ...sections };
    this.state = {
      ...this.state,
      workspaceId: snapshot.workspaceId || '',
      projectName: snapshot.projectName || cadName || 'Projet CAD',
      cadFileName: cadName,
      cadFilePath: cadPath,
      projectFilePath: snapshot.projectFilePath || '',
      lastSavedAt: snapshot.savedAt || null,
      isDirty: false,
      isSaving: false,
      isManualOffline: manualOffline,
    };

    this.mirrorToLocalCache(cadName || 'default', this.sections);
    this.rememberLastWorkspace();
    this.emit();

    window.dispatchEvent(
      new CustomEvent('kjl-workspace-loaded', {
        detail: {
          cadFileName: cadName,
          cadFilePath: cadPath,
          sections: this.sections,
          fromDisk: true,
        },
      })
    );

    if (this.sections.polyline) {
      window.dispatchEvent(
        new CustomEvent('kjl-polyline-sync', {
          detail: {
            cacheKey: `kjl_opt_polyline_${cadName || 'default'}`,
            source: 'workspace',
            data: this.sections.polyline,
          },
        })
      );
    }
  }

  public async saveNow(opts: { targetPath?: string; silent?: boolean } = {}): Promise<KJLWorkspaceSnapshot | null> {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }

    const targetPath = opts.targetPath ?? this.state.projectFilePath;
    const cadName = this.state.cadFileName;
    const cadPath = this.state.cadFilePath;
    const projectName =
      targetPath
        ? targetPath.split(/[\\/]/).pop() || this.state.projectName
        : this.state.projectName || cadName || 'Projet sans titre';

    const snapshot: KJLWorkspaceSnapshot = {
      version: 1,
      workspaceId: this.state.workspaceId || undefined,
      projectName,
      cadFileName: cadName,
      cadFilePath: cadPath,
      projectFilePath: targetPath || undefined,
      savedAt: new Date().toISOString(),
      data: { ...this.sections },
    };

    this.state.isSaving = true;
    this.emit();

    try {
      const res = await CADService.saveWorkspace({
        id: this.state.workspaceId || undefined,
        cadFileName: cadName,
        cadFilePath: cadPath,
        snapshot: snapshot as unknown as Record<string, unknown>,
        targetPath: targetPath || undefined,
      });

      this.state = {
        ...this.state,
        workspaceId: res?.id || this.state.workspaceId,
        projectName: res?.projectName || projectName,
        projectFilePath: res?.targetPath || targetPath || this.state.projectFilePath,
        lastSavedAt: res?.savedAt || snapshot.savedAt,
        isDirty: false,
        isSaving: false,
      };
      this.rememberLastWorkspace();
      this.emit();
      this.refreshRecentList();
      return { ...snapshot, workspaceId: this.state.workspaceId, savedAt: this.state.lastSavedAt || snapshot.savedAt };
    } catch (err) {
      this.state.isSaving = false;
      this.emit();
      if (!opts.silent) throw err;
      return null;
    }
  }

  public async openFromDialog(): Promise<{ cancelled: boolean; snapshot?: KJLWorkspaceSnapshot }> {
    const cadDir = this.state.cadFilePath
      ? this.state.cadFilePath.replace(/[\\/][^\\/]+$/, '')
      : undefined;
    const res = await CADService.chooseWorkspaceOpen(cadDir);
    if (res?.cancelled) return { cancelled: true };
    if (!res?.snapshot) throw new Error(res?.error || 'Impossible de charger le fichier projet.');

    this.applyLoadedSnapshot(res.snapshot, true);
    await this.refreshRecentList();
    return { cancelled: false, snapshot: res.snapshot };
  }

  public async openById(id: string): Promise<KJLWorkspaceSnapshot | null> {
    const res = await CADService.loadWorkspace({ id });
    if (!res?.exists || !res?.snapshot) return null;
    this.applyLoadedSnapshot(res.snapshot, true);
    return res.snapshot;
  }

  public async saveAsDialog(): Promise<{ cancelled: boolean; targetPath?: string }> {
    const base = (this.state.cadFileName || this.state.projectName || 'projet_cad').replace(/\.[^.]+$/, '');
    const cadDir = this.state.cadFilePath
      ? this.state.cadFilePath.replace(/[\\/][^\\/]+$/, '')
      : undefined;
    const res = await CADService.chooseWorkspaceSaveAs(`${base}.kjlproj`, cadDir);
    if (res?.cancelled || !res?.path) return { cancelled: true };

    await this.saveNow({ targetPath: res.path, silent: false });
    return { cancelled: false, targetPath: res.path };
  }

  public async deleteRecent(id: string): Promise<void> {
    const res = await CADService.deleteWorkspace(id);
    if (Array.isArray(res?.workspaces)) {
      this.state.recentWorkspaces = res.workspaces;
      this.emit();
    } else {
      await this.refreshRecentList();
    }
  }

  public createNewWorkspace() {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    const prevKey = this.state.cadFileName || 'default';
    this.sections = {};
    this.state = {
      ...this.state,
      workspaceId: '',
      projectName: this.state.cadFileName ? `${this.state.cadFileName} (Nouveau)` : 'Nouveau projet',
      projectFilePath: '',
      lastSavedAt: null,
      isDirty: false,
      isManualOffline: !this.state.cadFileName,
    };

    try {
      [
        `kjl_opt_block_list_${prevKey}`,
        `kjl_opt_layers_${prevKey}`,
        `kjl_opt_block_defs_${prevKey}`,
        `kjl_opt_block_insertions_${prevKey}`,
        `kjl_opt_polyline_${prevKey}`,
        `kjl_opt_polyline_settings_${prevKey}`,
        `kjl_opt_polyline_takeoff_${prevKey}`,
      ].forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage error
    }

    this.emit();
    window.dispatchEvent(new CustomEvent('kjl-workspace-cleared'));
  }
}

export const workspaceStore = new WorkspaceManager();
