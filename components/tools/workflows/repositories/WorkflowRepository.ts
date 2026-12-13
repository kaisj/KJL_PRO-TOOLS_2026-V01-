import {
  defaultBrowserStorage,
  type IJsonCacheStorage,
} from '../ports/IStorageProvider';
import { createWorkflowNode } from '../workflowTemplates';
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '../workflowTypes';

export class WorkflowRepository {
  private readonly storageKey: string;
  private readonly jsonStorage: IJsonCacheStorage;

  constructor(
    storageKey: string = 'kjl_workflows_saved_v1',
    jsonStorage: IJsonCacheStorage = defaultBrowserStorage
  ) {
    this.storageKey = storageKey;
    this.jsonStorage = jsonStorage;
  }

  public clone(def: WorkflowDefinition): WorkflowDefinition {
    return {
      ...def,
      nodes: def.nodes.map((n) => ({ ...n, config: { ...(n.config || {}) } })),
      edges: def.edges.map((e) => ({ ...e })),
    };
  }

  public loadAll(): WorkflowDefinition[] {
    const stored = this.jsonStorage.readJSON<WorkflowDefinition[]>(this.storageKey);
    return Array.isArray(stored) ? stored : [];
  }

  public saveAll(list: WorkflowDefinition[]): void {
    this.jsonStorage.writeJSON(this.storageKey, list);
  }

  public save(
    existing: WorkflowDefinition[],
    workflow: WorkflowDefinition
  ): { list: WorkflowDefinition[]; saved: WorkflowDefinition } {
    const targetId = workflow.id || `wf_${Date.now().toString(36)}`;
    const toSave: WorkflowDefinition = {
      ...this.clone(workflow),
      id: targetId,
      isTemplate: false,
      updatedAt: new Date().toISOString(),
    };
    const list = [toSave, ...existing.filter((w) => w.id !== targetId)];
    this.saveAll(list);
    return { list, saved: toSave };
  }

  public saveAs(
    existing: WorkflowDefinition[],
    source: WorkflowDefinition,
    meta: { name: string; category: string; description: string; isPinned: boolean }
  ): { list: WorkflowDefinition[]; saved: WorkflowDefinition } {
    const newId = `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const savedCopy: WorkflowDefinition = {
      ...this.clone(source),
      id: newId,
      name: meta.name.trim(),
      category: meta.category.trim() || 'Personnalisé',
      description: meta.description.trim(),
      isTemplate: false,
      isPinned: meta.isPinned,
      updatedAt: new Date().toISOString(),
    };
    const list = [savedCopy, ...existing];
    this.saveAll(list);
    return { list, saved: savedCopy };
  }

  public togglePin(
    existing: WorkflowDefinition[],
    id: string
  ): WorkflowDefinition[] {
    const list = existing.map((w) =>
      w.id === id ? { ...w, isPinned: !w.isPinned } : w
    );
    this.saveAll(list);
    return list;
  }

  public remove(
    existing: WorkflowDefinition[],
    id: string
  ): WorkflowDefinition[] {
    const list = existing.filter((w) => w.id !== id);
    this.saveAll(list);
    return list;
  }

  public createBlank(): WorkflowDefinition {
    return {
      id: `wf_${Date.now().toString(36)}`,
      name: 'Nouveau Pipeline CAD',
      description: 'Pipeline personnalisé',
      routingMode: 'bezier',
      nodes: [createWorkflowNode('source_query_entities', 120, 180)],
      edges: [],
      updatedAt: new Date().toISOString(),
    };
  }

  public mergeSnippetIntoWorkflow(
    current: WorkflowDefinition,
    snippet: WorkflowDefinition
  ): { updated: WorkflowDefinition; addedNodes: WorkflowNode[] } {
    if (snippet.nodes.length === 0) {
      return { updated: current, addedNodes: [] };
    }
    const minSrcX = Math.min(...snippet.nodes.map((n) => n.x));
    const minSrcY = Math.min(...snippet.nodes.map((n) => n.y));
    const maxCurrX =
      current.nodes.length > 0 ? Math.max(...current.nodes.map((n) => n.x)) + 340 : 80;
    const baseY = current.nodes.length > 0 ? Math.min(...current.nodes.map((n) => n.y)) : 140;

    const idMap = new Map<string, string>();
    const stamp = Date.now().toString(36);
    const clonedNodes: WorkflowNode[] = snippet.nodes.map((n, idx) => {
      const newId = `node_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
      idMap.set(n.id, newId);
      return {
        ...n,
        id: newId,
        x: Math.round((maxCurrX + (n.x - minSrcX)) / 20) * 20,
        y: Math.round((baseY + (n.y - minSrcY)) / 20) * 20,
        config: { ...(n.config || {}) },
      };
    });

    const clonedEdges: WorkflowEdge[] = snippet.edges
      .filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e, idx) => ({
        ...e,
        id: `edge_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        source: idMap.get(e.source)!,
        target: idMap.get(e.target)!,
      }));

    return {
      addedNodes: clonedNodes,
      updated: {
        ...current,
        nodes: [...current.nodes, ...clonedNodes],
        edges: [...current.edges, ...clonedEdges],
        updatedAt: new Date().toISOString(),
      },
    };
  }

  public serializeToJson(def: WorkflowDefinition): string {
    return JSON.stringify(def, null, 2);
  }

  public parseImportedJson(rawJson: string, fallbackName: string): WorkflowDefinition {
    const parsed = JSON.parse(rawJson || '{}');
    if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.edges)) {
      throw new Error('Structure de workflow invalide.');
    }
    return {
      id: `wf_${Date.now().toString(36)}`,
      name: String(parsed.name || fallbackName),
      description: String(parsed.description || ''),
      routingMode: parsed.routingMode === 'orthogonal' ? 'orthogonal' : 'bezier',
      nodes: parsed.nodes,
      edges: parsed.edges,
      updatedAt: new Date().toISOString(),
      isTemplate: false,
    };
  }
}

export const workflowRepository = new WorkflowRepository();
