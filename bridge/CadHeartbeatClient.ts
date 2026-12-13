import { FLASK_HOST, HttpTransportClient } from './HttpTransportClient';
import type {
  CADInstanceInfo,
  HeartbeatCallback,
  HeartbeatState,
  OpenDrawing,
} from './types';

export class CADHeartbeatClient extends HttpTransportClient {
  private static readonly FAILURE_GRACE_MS = 20000;

  private state: HeartbeatState = {
    connected: false,
    status: 'disconnected',
    active_document: '',
    document_path: '',
    active_layer: '',
    selection_count: 0,
    open_documents: [],
    active_plugin_port: 5055,
    active_pid: 0,
    active_exe_path: '',
    autocad_version: '',
    cad_instances: [],
    error: null,
    lastSuccess: null,
    retryCount: 0,
  };

  private subscribers: Set<HeartbeatCallback> = new Set();
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private checkPromise: Promise<HeartbeatState> | null = null;
  private isRunning = false;
  private pollGeneration = 0;
  private pollInterval = 2000;
  private maxRetries = 4;

  public subscribe(cb: HeartbeatCallback): () => void {
    this.subscribers.add(cb);
    cb({ ...this.state });
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private emit() {
    const currentState = { ...this.state };
    this.subscribers.forEach((cb) => cb(currentState));
  }

  private areOpenDrawingsEqual(a: OpenDrawing[], b: OpenDrawing[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((drawing, index) => {
      const next = b[index];
      return (
        Boolean(next) &&
        drawing.name === next.name &&
        drawing.path === next.path &&
        drawing.is_active === next.is_active
      );
    });
  }

  private areCadInstancesEqual(a: CADInstanceInfo[], b: CADInstanceInfo[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((inst, index) => {
      const next = b[index];
      return (
        Boolean(next) &&
        inst.port === next.port &&
        inst.pid === next.pid &&
        inst.is_selected === next.is_selected &&
        inst.cad_state === next.cad_state &&
        inst.active_document === next.active_document &&
        inst.document_path === next.document_path &&
        this.areOpenDrawingsEqual(inst.open_documents, next.open_documents)
      );
    });
  }

  private hasSubscriberVisibleChanges(previous: HeartbeatState, next: HeartbeatState): boolean {
    return (
      previous.connected !== next.connected ||
      previous.status !== next.status ||
      previous.active_document !== next.active_document ||
      previous.document_path !== next.document_path ||
      previous.active_layer !== next.active_layer ||
      previous.selection_count !== next.selection_count ||
      previous.active_plugin_port !== next.active_plugin_port ||
      previous.active_pid !== next.active_pid ||
      previous.active_exe_path !== next.active_exe_path ||
      previous.autocad_version !== next.autocad_version ||
      previous.error !== next.error ||
      previous.retryCount !== next.retryCount ||
      !this.areOpenDrawingsEqual(previous.open_documents, next.open_documents) ||
      !this.areCadInstancesEqual(previous.cad_instances, next.cad_instances)
    );
  }

  public async checkOnce(): Promise<HeartbeatState> {
    if (this.checkPromise) return this.checkPromise;
    this.checkPromise = this.performCheck().finally(() => {
      this.checkPromise = null;
    });
    return this.checkPromise;
  }

  private normalizeOpenDrawings(rawList: unknown): OpenDrawing[] {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).name === 'string'
      )
      .map((item: Record<string, unknown>) => ({
        name: item.name as string,
        path: typeof item.path === 'string' ? item.path : '',
        is_active: item.is_active === true,
      }));
  }

  private async performCheck(): Promise<HeartbeatState> {
    const previousState = this.state;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${this.baseHost}/api/watchdog`, {
        method: 'GET',
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
      const data = await res.json();

      const connected = data.connected === true;
      const activeDocument =
        typeof data.active_document === 'string' ? data.active_document.trim() : '';
      const documentPath =
        typeof data.document_path === 'string' ? data.document_path.trim() : '';
      const backendError =
        typeof data.error_log === 'string' && data.error_log.trim()
          ? data.error_log.trim()
          : null;
      const openDocuments = this.normalizeOpenDrawings(data.open_documents);
      const cadInstances: CADInstanceInfo[] = Array.isArray(data.cad_instances)
        ? data.cad_instances
            .filter(
              (item: unknown): item is Record<string, unknown> =>
                item !== null &&
                typeof item === 'object' &&
                typeof (item as Record<string, unknown>).port === 'number'
            )
            .map((item: Record<string, unknown>) => ({
              port: Number(item.port),
              url: typeof item.url === 'string' ? item.url : `http://127.0.0.1:${item.port}`,
              pid: Number(item.pid || 0),
              exe_path: typeof item.exe_path === 'string' ? item.exe_path : '',
              autocad_version: typeof item.autocad_version === 'string' ? item.autocad_version : '',
              label:
                typeof item.label === 'string' && item.label.trim() ? item.label : 'AutoCAD',
              cad_state: typeof item.cad_state === 'string' ? item.cad_state : 'ready',
              active_document: typeof item.active_document === 'string' ? item.active_document : '',
              document_path: typeof item.document_path === 'string' ? item.document_path : '',
              active_layer: typeof item.active_layer === 'string' ? item.active_layer : '',
              selection_count: Number(item.selection_count || 0),
              is_saving: item.is_saving === true,
              open_documents: this.normalizeOpenDrawings(item.open_documents),
              is_selected: item.is_selected === true,
            }))
        : [];

      this.state = {
        connected,
        status: connected ? 'connected' : 'error',
        active_document: connected ? activeDocument : '',
        document_path: connected ? documentPath : '',
        active_layer: connected ? data.active_layer || '0' : '',
        selection_count: connected && typeof data.selection_count === 'number' ? data.selection_count : 0,
        open_documents: connected ? openDocuments : [],
        active_plugin_port:
          typeof data.active_plugin_port === 'number' ? data.active_plugin_port : 5055,
        active_pid: connected && typeof data.active_pid === 'number' ? data.active_pid : 0,
        active_exe_path:
          connected && typeof data.active_exe_path === 'string' ? data.active_exe_path : '',
        autocad_version:
          connected && typeof data.autocad_version === 'string' ? data.autocad_version : '',
        cad_instances: cadInstances,
        error: connected ? null : backendError || 'AutoCAD n’est pas joignable.',
        lastSuccess: connected ? new Date() : this.state.lastSuccess,
        retryCount: connected ? 0 : Math.min(this.state.retryCount + 1, this.maxRetries),
      };
    } catch (err: unknown) {
      this.handleFailure(new Error(this.describeNetworkError(err)));
    } finally {
      clearTimeout(timeoutId);
    }

    if (this.hasSubscriberVisibleChanges(previousState, this.state)) this.emit();
    return this.state;
  }

  private handleFailure(err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const withinGracePeriod =
      this.state.connected &&
      this.state.lastSuccess !== null &&
      Date.now() - this.state.lastSuccess.getTime() < CADHeartbeatClient.FAILURE_GRACE_MS;
    const retryCount = Math.min(this.state.retryCount + 1, this.maxRetries);

    this.state = {
      ...this.state,
      connected: withinGracePeriod,
      status: withinGracePeriod || retryCount < this.maxRetries ? 'reconnecting' : 'error',
      active_document: withinGracePeriod ? this.state.active_document : '',
      document_path: withinGracePeriod ? this.state.document_path : '',
      active_layer: withinGracePeriod ? this.state.active_layer : '',
      selection_count: withinGracePeriod ? this.state.selection_count : 0,
      open_documents: withinGracePeriod ? this.state.open_documents : [],
      active_pid: withinGracePeriod ? this.state.active_pid : 0,
      active_exe_path: withinGracePeriod ? this.state.active_exe_path : '',
      autocad_version: withinGracePeriod ? this.state.autocad_version : '',
      cad_instances: withinGracePeriod ? this.state.cad_instances : [],
      error: withinGracePeriod ? null : `Serveur AutoCAD indisponible : ${errorMsg}`,
      lastSuccess: this.state.lastSuccess,
      retryCount,
    };
  }

  public start(intervalMs: number = 2000) {
    if (this.isRunning) return;
    this.pollInterval = Math.max(1000, intervalMs);
    this.isRunning = true;
    const generation = ++this.pollGeneration;

    const poll = () => {
      this.checkOnce().finally(() => {
        if (this.isRunning && this.pollGeneration === generation) {
          this.pollTimer = setTimeout(poll, this.pollInterval);
        }
      });
    };
    poll();
  }

  public stop() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.isRunning = false;
    this.pollGeneration += 1;
  }

  public async forceReconnect(): Promise<HeartbeatState> {
    this.state.retryCount = 0;
    this.state.status = 'reconnecting';
    this.emit();
    if (this.checkPromise) await this.checkPromise;
    return this.checkOnce();
  }

  public getState(): HeartbeatState {
    return { ...this.state };
  }
}

export const CADHeartbeat = new CADHeartbeatClient();

export function getDocumentDownloadUrl(filePath: string): string {
  return `${FLASK_HOST}/api/download_document?path=${encodeURIComponent(filePath)}`;
}
