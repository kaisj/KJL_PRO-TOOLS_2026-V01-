import type { WorkflowDefinition } from '../workflowTypes';

export interface IGraphCommand {
  readonly label: string;
  readonly mergeKey?: string;
  readonly mergeWindowMs?: number;
  readonly timestamp: number;
  execute(current: WorkflowDefinition): WorkflowDefinition;
  undo(current: WorkflowDefinition): WorkflowDefinition;
  tryMerge?(next: IGraphCommand): IGraphCommand | null;
}

export function cloneWorkflowDefinition(def: WorkflowDefinition): WorkflowDefinition {
  return {
    ...def,
    nodes: def.nodes.map((n) => ({ ...n, config: { ...(n.config || {}) } })),
    edges: def.edges.map((e) => ({ ...e })),
  };
}

export class GraphSnapshotCommand implements IGraphCommand {
  public readonly label: string;
  public readonly mergeKey?: string;
  public readonly mergeWindowMs: number;
  public readonly timestamp: number;
  private readonly before: WorkflowDefinition;
  private readonly after: WorkflowDefinition;

  constructor(params: {
    label: string;
    before: WorkflowDefinition;
    after: WorkflowDefinition;
    mergeKey?: string;
    mergeWindowMs?: number;
    timestamp?: number;
  }) {
    this.label = params.label;
    this.before = cloneWorkflowDefinition(params.before);
    this.after = cloneWorkflowDefinition(params.after);
    this.mergeKey = params.mergeKey;
    this.mergeWindowMs = params.mergeWindowMs ?? 450;
    this.timestamp = params.timestamp ?? Date.now();
  }

  public execute(): WorkflowDefinition {
    return cloneWorkflowDefinition(this.after);
  }

  public undo(): WorkflowDefinition {
    return cloneWorkflowDefinition(this.before);
  }

  public tryMerge(next: IGraphCommand): IGraphCommand | null {
    if (!(next instanceof GraphSnapshotCommand)) return null;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return null;
    if (next.timestamp - this.timestamp > this.mergeWindowMs) return null;
    return new GraphSnapshotCommand({
      label: next.label,
      before: this.before,
      after: next.after,
      mergeKey: this.mergeKey,
      mergeWindowMs: this.mergeWindowMs,
      timestamp: next.timestamp,
    });
  }
}

export class WorkflowCommandHistory {
  private undoStack: IGraphCommand[] = [];
  private redoStack: IGraphCommand[] = [];
  private readonly maxDepth: number;

  constructor(maxDepth: number = 60) {
    this.maxDepth = maxDepth;
  }

  public get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }

  public get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }

  public get depth(): { undo: number; redo: number } {
    return { undo: this.undoStack.length, redo: this.redoStack.length };
  }

  public executeAndRecord(
    command: IGraphCommand,
    currentState: WorkflowDefinition
  ): WorkflowDefinition {
    const nextState = command.execute(currentState);
    const prevTop = this.undoStack[this.undoStack.length - 1];
    const merged = prevTop?.tryMerge?.(command) ?? null;

    if (merged) {
      this.undoStack[this.undoStack.length - 1] = merged;
    } else {
      this.undoStack.push(command);
      if (this.undoStack.length > this.maxDepth) {
        this.undoStack.shift();
      }
    }
    this.redoStack = [];
    return nextState;
  }

  public undo(currentState: WorkflowDefinition): WorkflowDefinition | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    const restored = cmd.undo(currentState);
    this.redoStack.push(cmd);
    return restored;
  }

  public redo(currentState: WorkflowDefinition): WorkflowDefinition | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    const reapplied = cmd.execute(currentState);
    this.undoStack.push(cmd);
    return reapplied;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
