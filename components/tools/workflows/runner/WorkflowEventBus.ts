import type {
  NodeExecutionState,
  WorkflowLogEntry,
  WorkflowRevertRecord,
} from '../workflowTypes';

export type WorkflowEdgeStatus = 'idle' | 'active' | 'success' | 'skipped' | 'error';

export interface WorkflowEventMap {
  'node:state': { nodeId: string; state: NodeExecutionState };
  'edge:state': { edgeId: string; status: WorkflowEdgeStatus };
  'log:entry': WorkflowLogEntry;
  'revert:recorded': WorkflowRevertRecord;
}

export type WorkflowEventName = keyof WorkflowEventMap;
export type WorkflowEventListener<K extends WorkflowEventName> = (
  payload: WorkflowEventMap[K]
) => void;

export class WorkflowEventBus {
  private readonly listeners: {
    [K in WorkflowEventName]?: Set<WorkflowEventListener<K>>;
  } = {};

  public on<K extends WorkflowEventName>(
    event: K,
    listener: WorkflowEventListener<K>
  ): () => void {
    let set = this.listeners[event] as Set<WorkflowEventListener<K>> | undefined;
    if (!set) {
      set = new Set<WorkflowEventListener<K>>();
      this.listeners[event] = set as never;
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  public once<K extends WorkflowEventName>(
    event: K,
    listener: WorkflowEventListener<K>
  ): () => void {
    const off = this.on(event, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  public emit<K extends WorkflowEventName>(event: K, payload: WorkflowEventMap[K]): void {
    const set = this.listeners[event] as Set<WorkflowEventListener<K>> | undefined;
    if (!set || set.size === 0) return;
    for (const listener of Array.from(set)) {
      listener(payload);
    }
  }

  public clear(event?: WorkflowEventName): void {
    if (event) {
      this.listeners[event]?.clear();
      return;
    }
    (Object.keys(this.listeners) as WorkflowEventName[]).forEach((k) => {
      this.listeners[k]?.clear();
    });
  }
}
