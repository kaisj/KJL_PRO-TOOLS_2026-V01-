import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import {
  XlsxSpreadsheetExporter,
  type ISpreadsheetExporter,
} from '../../ports/ISpreadsheetExporter';
import type { WorkflowNode, WorkflowPayload } from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils, SimulationDataFactory } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class CadTableStrategy implements INodeStrategy {
  public readonly nodeType = 'output_cad_table' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private isCoordinateTableConfig(cfg: Record<string, unknown>): boolean {
    const mode = String(cfg.contentMode || '').trim().toLowerCase();
    if (mode === 'coordinates') return true;
    if (mode && mode !== 'auto') return false;
    const hint = `${cfg.title || ''} ${cfg.headerType || ''} ${cfg.headerCount || ''}`;
    return /coordonn|\bx\s*\/\s*y\s*\/\s*z\b/i.test(hint);
  }

  private formatTableCoord(value: unknown): string | null {
    if (value === undefined || value === null || value === '') return null;
    const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
    if (!Number.isFinite(num)) return null;
    return num.toFixed(3);
  }

  private prepareTable(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    activeFile?: string
  ) {
    const rawRows =
      input.summaryRows.length > 0
        ? input.summaryRows
        : input.blocks.length > 0
          ? input.blocks
          : input.layers.length > 0
            ? input.layers
            : input.entities;

    const coordinateMode = this.isCoordinateTableConfig(cfg);
    const normalizedRows = (rawRows as unknown as ReadonlyArray<Record<string, unknown>>)
      .slice(0, 500)
      .map((r, idx) => {
      const blockNameCandidate = r?.name ?? r?.blockName;
      const rawType = String(r?.type ?? r?.layer ?? r?.color ?? 'Entité');
      const displayType =
        rawType === 'Static' ? 'Simple' : rawType === 'Dynamic' ? 'Dynamique' : rawType;
      const name = String(
        blockNameCandidate ??
          (r?.handle ? `${r?.entityType || 'Entité'} (${r.handle})` : r?.layer) ??
          `Ligne ${idx + 1}`
      );
      if (coordinateMode) {
        const pt = PayloadUtils.extractPointCoords(r);
        const xs = this.formatTableCoord(pt.x);
        const ys = this.formatTableCoord(pt.y);
        const zs = this.formatTableCoord(pt.z ?? 0);
        const hasXY = xs !== null && ys !== null;
        return {
          index: String(idx + 1),
          name,
          ...(blockNameCandidate ? { previewName: String(blockNameCandidate) } : {}),
          x: xs ?? '—',
          y: ys ?? '—',
          z: hasXY ? (zs ?? '0.000') : '—',
        };
      }
      return {
        name,
        ...(blockNameCandidate ? { previewName: String(blockNameCandidate) } : {}),
        count: String(r?.count ?? r?.total ?? r?.entityType ?? r?.totalLength ?? '1'),
        type: displayType,
      };
    });

    const title = PayloadUtils.interpolateVars(
      String(cfg.title || 'Synthèse Workflow KJL'),
      input,
      activeFile
    );

    return { normalizedRows, title, coordinateMode };
  }

  private resolvePlacement(cfg: Record<string, unknown>) {
    const rawMode = String(cfg.placementMode || 'interactive').trim().toLowerCase();
    const placementMode: 'interactive' | 'coordinates' | 'view_center' =
      rawMode === 'coordinates' || rawMode === 'view_center' || rawMode === 'interactive'
        ? rawMode
        : 'interactive';
    const x = Number(cfg.insertX ?? cfg.x ?? 0);
    const y = Number(cfg.insertY ?? cfg.y ?? 0);
    const z = Number(cfg.insertZ ?? cfg.z ?? 0);
    if (placementMode === 'coordinates' && (!Number.isFinite(x) || !Number.isFinite(y))) {
      throw new Error("Coordonnées d'insertion X/Y invalides pour le Tableau AutoCAD.");
    }
    const insertionPoint =
      placementMode === 'coordinates'
        ? { x, y, z: Number.isFinite(z) ? z : 0 }
        : undefined;
    const layer = String(cfg.layer || 'KJL_TABLEAUX').trim() || 'KJL_TABLEAUX';
    const rawHeight = Number(cfg.textHeight);
    const textHeight = Number.isFinite(rawHeight) && rawHeight >= 0.1 ? Math.min(1000, rawHeight) : 2.5;
    const zoomAfterInsert = Boolean(cfg.zoomAfterInsert);
    return { placementMode, insertionPoint, layer, textHeight, zoomAfterInsert };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { normalizedRows, title, coordinateMode } = this.prepareTable(
      cfg,
      input,
      callbacks.activeFile
    );
    const { placementMode, insertionPoint, layer } = this.resolvePlacement(cfg);
    const posLabel =
      placementMode === 'coordinates' && insertionPoint
        ? `aux coordonnées (${insertionPoint.x}, ${insertionPoint.y}, ${insertionPoint.z})`
        : placementMode === 'view_center'
          ? 'au centre de la vue active'
          : 'par pointage manuel dans AutoCAD';
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Insérerait un Tableau AutoCAD « ${title} » (${normalizedRows.length} ligne(s), calque ${layer}${coordinateMode ? ', colonnes X/Y/Z séparées' : ''}${cfg.includePreview ? ', avec colonne Aperçu' : ''}) ${posLabel}.`,
      processedCount: normalizedRows.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { normalizedRows, title, coordinateMode } = this.prepareTable(
      cfg,
      input,
      callbacks.activeFile
    );

    if (normalizedRows.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucune donnée à insérer dans le Tableau AutoCAD.',
        processedCount: 0,
      };
    }

    const { placementMode, insertionPoint, layer, textHeight, zoomAfterInsert } =
      this.resolvePlacement(cfg);

    const includePreview = Boolean(cfg.includePreview);
    const coordinateColumns: Array<{
      key: string;
      header: string;
      widthFactor: number;
      align: 'left' | 'center' | 'right';
    }> | undefined = coordinateMode
      ? [
          { key: 'index', header: 'N°', widthFactor: 8, align: 'left' },
          { key: 'x', header: 'X', widthFactor: 14, align: 'right' },
          { key: 'y', header: 'Y', widthFactor: 14, align: 'right' },
          { key: 'z', header: 'Z', widthFactor: 10, align: 'right' },
        ]
      : undefined;
    const res = await this.cadGateway.createCADTable(normalizedRows, {
      title,
      headerName: String(cfg.headerName || 'Élément / Calque'),
      headerCount: String(cfg.headerCount || 'Valeur / Qté'),
      headerType: String(cfg.headerType || 'Détail / Type'),
      includePreview,
      headerPreview: String(cfg.headerPreview || 'Aperçu').trim() || 'Aperçu',
      layer,
      textHeight,
      placementMode,
      interactivePlacement: placementMode === 'interactive',
      zoomAfterInsert,
      expectedDocument: callbacks.activeFile || undefined,
      ...(coordinateColumns ? { columns: coordinateColumns } : {}),
      ...(insertionPoint ? { insertionPoint } : {}),
    });

    if (res?.cancelled) {
      return {
        output: input,
        branchTaken: 'out',
        message: "Insertion du Tableau AutoCAD annulée par l'utilisateur dans AutoCAD.",
        processedCount: 0,
      };
    }

    if (res && res.success === false) {
      throw new Error(res.error || 'Création du tableau AutoCAD impossible.');
    }

    const pt = res?.insertionPoint || insertionPoint;
    const coordStr =
      pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)
        ? ` · X=${Number(pt.x).toFixed(2)} Y=${Number(pt.y).toFixed(2)} Z=${Number(pt.z ?? 0).toFixed(2)}`
        : '';
    const handleStr = res?.handle ? ` · Handle #${res.handle}` : '';
    const layerStr = res?.layer ? ` · Calque ${res.layer}` : '';
    const spaceStr = res?.space ? ` (${res.space})` : '';

    return {
      output: res?.handle
        ? {
            ...input,
            handles: [res.handle],
          }
        : input,
      branchTaken: 'out',
      message: `Tableau AutoCAD « ${title} » inséré (${res?.rowCount ?? normalizedRows.length} ligne(s)${includePreview ? ', avec aperçu' : ''}${handleStr}${layerStr}${spaceStr}${coordStr}).`,
      processedCount: res?.rowCount ?? normalizedRows.length,
    };
  }
}

export class ZoomEntitiesStrategy implements INodeStrategy {
  public readonly nodeType = 'output_zoom_entities' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    _node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const handle = input.handles[0];
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Cadrerait AutoCAD sur le handle ${handle || '(premier objet)'}.`,
      processedCount: handle ? 1 : 0,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const handle = input.handles[0];
    if (!handle) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucun handle disponible pour le zoom.',
        processedCount: 0,
      };
    }
    await this.cadGateway.zoomEntity({
      handle,
      expectedDocument: callbacks.activeFile || undefined,
      bringToFront: cfg.bringToFront !== false,
    });
    return {
      output: input,
      branchTaken: 'out',
      message: `Vue AutoCAD cadrée sur l’objet ${handle}.`,
      processedCount: 1,
    };
  }
}

export class ExportExcelStrategy implements INodeStrategy {
  public readonly nodeType = 'output_export_excel' as const;

  constructor(
    private readonly cadGateway: ICadGateway = CADService,
    private readonly spreadsheetExporter: ISpreadsheetExporter = new XlsxSpreadsheetExporter()
  ) {}

  private pick(obj: unknown, keys: string[]): unknown {
    if (!obj || typeof obj !== 'object') return undefined;
    const record = obj as Record<string, unknown>;
    for (const key of keys) {
      if (record[key] !== undefined && record[key] !== null && record[key] !== '') return record[key];
    }
    return undefined;
  }

  private asNum(value: unknown): number | undefined {
    if (value === undefined || value === null || value === '' || typeof value === 'boolean') {
      return undefined;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  }

  private extractCoords(row: unknown): { x?: number; y?: number; z?: number } {
    const rowRecord: Record<string, unknown> =
      row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
    const pt =
      rowRecord.position ??
      rowRecord.insertionPoint ??
      rowRecord.basePoint ??
      rowRecord.coords ??
      (rowRecord.point && typeof rowRecord.point === 'object' ? rowRecord.point : undefined);
    const arrPt = Array.isArray(pt) ? (pt as unknown[]) : undefined;
    const objPt =
      pt && !Array.isArray(pt) && typeof pt === 'object'
        ? (pt as Record<string, unknown>)
        : undefined;
    return {
      x: this.asNum(this.pick(row, ['x', 'X', 'posX', 'positionX', 'east', 'Easting']) ?? objPt?.x ?? objPt?.X ?? arrPt?.[0]),
      y: this.asNum(this.pick(row, ['y', 'Y', 'posY', 'positionY', 'north', 'Northing']) ?? objPt?.y ?? objPt?.Y ?? arrPt?.[1]),
      z: this.asNum(this.pick(row, ['z', 'Z', 'posZ', 'positionZ', 'elevation', 'Elevation']) ?? objPt?.z ?? objPt?.Z ?? arrPt?.[2]),
    };
  }

  private normalizeHandle(raw: unknown): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    return trimmed.toUpperCase();
  }

  private handleLookupKeys(raw: unknown): string[] {
    const up = this.normalizeHandle(raw);
    if (!up) return [];
    const stripped = up.replace(/^0X/, '').replace(/^0+/, '') || '0';
    return stripped !== up ? [up, stripped] : [up];
  }

  private parseCustomColumns(raw: unknown): string[] {
    return String(raw || '').split(/[\n,;]+/).map((column) => column.trim()).filter(Boolean);
  }

  private normalizeProfile(cfg: Record<string, unknown>): 'auto' | 'coordinates' | 'quantities' | 'custom' {
    const profile = String(cfg.exportProfile || 'auto').trim().toLowerCase();
    return profile === 'coordinates' || profile === 'quantities' || profile === 'custom'
      ? profile
      : 'auto';
  }

  private normalizeSource(
    cfg: Record<string, unknown>
  ): 'auto' | 'entities' | 'summaryRows' | 'blocks' | 'layers' | 'handles' {
    const source = String(cfg.dataSource || 'auto').trim();
    return source === 'entities' || source === 'summaryRows' || source === 'blocks' ||
      source === 'layers' || source === 'handles'
      ? source
      : 'auto';
  }

  private selectSourceRows(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    profile: 'auto' | 'coordinates' | 'quantities' | 'custom',
    onlyBlocks: boolean
  ): Array<Record<string, unknown>> {
    const handles = input.handles.map((handle) => ({ Handle: handle, handle }));
    const sources: Record<string, Array<Record<string, unknown>>> = {
      entities: input.entities as unknown as Array<Record<string, unknown>>,
      summaryRows: input.summaryRows,
      blocks: input.blocks,
      layers: input.layers,
      handles,
    };
    const requested = this.normalizeSource(cfg);
    if (requested !== 'auto') {
      const chosen = sources[requested] || [];
      if (chosen.length > 0) return chosen;
      // Seamless fallback when 'entities' is configured upstream of a scan-blocks pipeline
      if (requested === 'entities' && (profile === 'coordinates' || onlyBlocks)) {
        return input.blocks.length ? input.blocks
          : input.summaryRows.length ? input.summaryRows
          : handles;
      }
      return chosen;
    }
    if ((profile === 'coordinates' || onlyBlocks) && input.entities.length > 0) {
      return input.entities as unknown as Array<Record<string, unknown>>;
    }
    return input.summaryRows.length ? input.summaryRows
      : input.entities.length
        ? (input.entities as unknown as Array<Record<string, unknown>>)
      : input.blocks.length ? input.blocks
      : input.layers.length ? input.layers
      : handles;
  }

  private isBlockRow(row: Record<string, unknown>): boolean {
    if (row && (row.totalLength !== undefined || row.totalArea !== undefined || row.visible !== undefined)) {
      return false;
    }
    const type = String(this.pick(row, ['entityType', 'type', 'Type']) || '').toUpperCase();
    const name = String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim();
    return type.includes('INSERT') || type.includes('BLOCK') || type === 'STATIC' || type === 'DYNAMIC' || Boolean(name);
  }

  private isBlockSummaryRow(row: Record<string, unknown>): boolean {
    if (!row || typeof row !== 'object') return false;
    if (this.pick(row, ['handle', 'Handle', 'HANDLE', 'id'])) return false;
    if (row.visible !== undefined || row.totalLength !== undefined || row.totalArea !== undefined) {
      return false;
    }
    const hasName = Boolean(String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim());
    if (!hasName) return false;
    const type = String(this.pick(row, ['entityType', 'type', 'Type']) || '').toLowerCase();
    const hasCount = this.pick(row, ['count', 'Count', 'total', 'Quantite']) !== undefined;
    return type === 'static' || type === 'dynamic' || type.includes('block') || hasCount;
  }

  private aggregateRows(rows: Array<Record<string, unknown>>, groupBy: string): Array<Record<string, unknown>> {
    const aliases: Record<string, string[]> = {
      blockName: ['blockName', 'Bloc', 'name', 'Name'],
      layer: ['layer', 'Layer', 'Calque'],
      entityType: ['entityType', 'type', 'Type'],
      name: ['name', 'Name', 'blockName', 'Bloc'],
    };
    const keys = aliases[groupBy] || [groupBy, groupBy.toLowerCase(), groupBy.toUpperCase()];
    const groups = new Map<string, { sample: Record<string, unknown>; count: number }>();
    for (const row of rows) {
      const key = String(this.pick(row, keys) ?? '(vide)').trim() || '(vide)';
      const rowQty = this.asNum(this.pick(row, ['count', 'Count', 'total', 'Quantite']));
      const increment = !this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']) && rowQty !== undefined && rowQty > 0
        ? rowQty
        : 1;
      const group = groups.get(key);
      if (group) group.count += increment;
      else groups.set(key, { sample: row, count: increment });
    }
    return Array.from(groups.entries()).map(([key, group], index) => ({
      ...group.sample,
      Index: index + 1,
      Groupe: key,
      [groupBy]: key,
      Quantite: group.count,
      Count: group.count,
    }));
  }

  private registerCoordEntry(
    index: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>,
    entry: { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }
  ): void {
    for (const key of this.handleLookupKeys(entry.handle)) {
      index.set(key, entry);
    }
  }

  private getCoordEntry(
    index: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>,
    handle: string
  ) {
    for (const key of this.handleLookupKeys(handle)) {
      const hit = index.get(key);
      if (hit) return hit;
    }
    return undefined;
  }

  private async buildCoordIndex(
    enabled: boolean,
    rows: Array<Record<string, unknown>>,
    input: WorkflowPayload,
    activeFile?: string
  ): Promise<{
    index: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>;
    instances: Array<Record<string, unknown>>;
    defPoints: Map<string, { x?: number; y?: number; z?: number }>;
    warnings: string[];
  }> {
    const index = new Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>();
    const defPoints = new Map<string, { x?: number; y?: number; z?: number }>();
    const instances: Array<Record<string, unknown>> = [];
    const warnings: string[] = [];
    if (!enabled) return { index, instances, defPoints, warnings };

    const includeXrefs = Boolean(
      input.meta?.includeXrefs ||
      input.blocks.some((b) => b?.isXrefContent || b?.isXref || b?.isXRef) ||
      rows.some((r) => r?.isXrefContent || r?.isXref || r?.isXRef)
    );
    const seenHandles = new Set<string>();
    const pushInstance = (raw: unknown, forcedBlockName?: string, forcedType?: string) => {
      const rec: Record<string, unknown> =
        raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const handle = this.normalizeHandle(rec.handle || rec.Handle);
      const coords = this.extractCoords(raw);
      const name = String(forcedBlockName || rec.name || rec.blockName || rec.BlockName || '').trim();
      const layer = String(rec.layer || rec.Layer || '').trim();
      const type = String(forcedType || rec.type || rec.Type || (rec.dynamicName ? 'DynamicBlockReference' : 'BlockReference'));
      const item = {
        handle,
        Handle: handle,
        name,
        blockName: name,
        layer,
        type,
        x: coords.x,
        y: coords.y,
        z: coords.z,
      };
      if (handle) {
        if (!seenHandles.has(handle)) {
          seenHandles.add(handle);
          instances.push(item);
        }
        this.registerCoordEntry(index, { ...item, handle });
      } else if (name && (coords.x !== undefined || coords.y !== undefined)) {
        instances.push(item);
      }
    };

    try {
      const response = await this.cadGateway.getBlockInsertionPoints({ includeXrefs, allInstances: true });
      const responseUnknown: unknown = response;
      const rawInstances: unknown[] | null = Array.isArray(responseUnknown)
        ? responseUnknown
        : Array.isArray((responseUnknown as { items?: unknown })?.items)
          ? ((responseUnknown as { items: unknown[] }).items)
          : null;
      if (rawInstances) {
        for (const point of rawInstances) {
          pushInstance(point);
        }
      } else if (response && typeof response === 'object') {
        for (const [blockName, pt] of Object.entries(response as Record<string, unknown>)) {
          if (pt && typeof pt === 'object') {
            const c = this.extractCoords(pt);
            if (c.x !== undefined || c.y !== undefined || c.z !== undefined) {
              defPoints.set(blockName.trim().toLowerCase(), c);
            }
          }
        }
      }
    } catch {
      warnings.push('Appel getBlockInsertionPoints indisponible — bascule sur getBlockDetails.');
    }

    // Fallback Tier 2: resolve per-instance coordinates via getBlockDetails if allInstances omitted definitions or returned legacy map
    if (typeof this.cadGateway.getBlockDetails === 'function') {
      const resolvedNames = new Set(
        instances.map((p) => String(p.name || p.blockName || '').trim().toLowerCase()).filter(Boolean)
      );
      const candidateNames = new Set<string>();
      for (const row of rows) {
        const bn = String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim();
        if (bn) candidateNames.add(bn);
      }
      for (const bn of input.blockNames) {
        if (bn) candidateNames.add(bn);
      }

      const missingBlockNames = Array.from(candidateNames).filter(
        (bn) => !resolvedNames.has(bn.toLowerCase())
      );

      const hasUnresolvedHandles = rows.some((r) => {
        const h = this.normalizeHandle(this.pick(r, ['handle', 'Handle', 'HANDLE', 'id']));
        if (!h) return false;
        const c = this.extractCoords(r);
        if (c.x !== undefined && c.y !== undefined) return false;
        return !this.getCoordEntry(index, h);
      });

      // If rows only have handles without blockName and Tier 1 returned no instances, discover drawing blocks first
      if (missingBlockNames.length === 0 && hasUnresolvedHandles && instances.length === 0) {
        try {
          const scanned = await this.cadGateway.scanBlocks({ includeXrefs });
          const scanList = Array.isArray(scanned) ? scanned : Array.isArray(scanned?.blocks) ? scanned.blocks : [];
          for (const b of scanList) {
            const bn = String(b?.name || b?.blockName || '').trim();
            if (bn && !resolvedNames.has(bn.toLowerCase())) missingBlockNames.push(bn);
          }
        } catch {
          // Optional scan fallback
        }
      }

      const queue = missingBlockNames.slice(0, 40);
      for (let i = 0; i < queue.length; i += 4) {
        const chunk = queue.slice(i, i + 4);
        await Promise.all(
          chunk.map(async (blockName) => {
            try {
              const details = await this.cadGateway.getBlockDetails!(blockName, 5000, activeFile);
              const detInstances = Array.isArray(details?.instances) ? details.instances : [];
              const blockType = details?.type === 'Dynamic' ? 'DynamicBlockReference' : 'BlockReference';
              for (const inst of detInstances) {
                pushInstance(inst, blockName, blockType);
              }
            } catch {
              // Ignore single block lookup error
            }
          })
        );
      }
    }

    return { index, instances, defPoints, warnings };
  }

  private getPresetColumns(preset: string, includeCoordinates: boolean): string[] {
    const coordinates = includeCoordinates ? ['X', 'Y', 'Z'] : [];
    switch (preset) {
      case 'coordinates': return ['Index', 'Handle', 'Type', 'Bloc', 'Calque', ...coordinates];
      case 'quantities': return ['Index', 'Bloc', 'Calque', 'Quantite'];
      case 'entities': return ['Index', 'Handle', 'Type', 'Bloc', 'Calque', 'Couleur', 'TypeLigne', 'EpaisseurLigne', 'EchelleTypeLigne', ...coordinates];
      case 'blocks': return ['Index', 'Bloc', 'Quantite', 'Calque', 'Handle', ...coordinates];
      case 'layers': return ['Index', 'Calque', 'Description', 'Couleur', 'TypeLigne', 'EpaisseurLigne', 'Quantite'];
      case 'takeoff': return ['Index', 'Calque', 'LongueurTotale', 'SurfaceTotale', 'Quantite'];
      default: return [];
    }
  }

  private projectRow(
    row: Record<string, unknown>,
    index: number,
    columns: string[],
    coordIndex: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string }>,
    defPoints: Map<string, { x?: number; y?: number; z?: number }>,
    includeCoordinates: boolean
  ): Record<string, unknown> {
    const handle = String(this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']) || '').trim();
    const point = handle ? this.getCoordEntry(coordIndex, handle) : undefined;
    const blockLabel = String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || point?.name || '').trim();
    const rowCoords = this.extractCoords(row);
    const defFallback = !handle && blockLabel ? defPoints.get(blockLabel.toLowerCase()) : undefined;
    const x = rowCoords.x ?? point?.x ?? defFallback?.x;
    const y = rowCoords.y ?? point?.y ?? defFallback?.y;
    const z = rowCoords.z ?? point?.z ?? defFallback?.z ?? (x !== undefined && y !== undefined ? 0 : undefined);

    const base: Record<string, unknown> = {
      ...row,
      Index: index + 1,
      Handle: handle,
      Type: this.pick(row, ['entityType', 'type', 'Type']) || point?.type || (point ? 'BlockReference' : ''),
      Bloc: blockLabel,
      Calque: this.pick(row, ['layer', 'Layer', 'Calque']) || point?.layer || '',
      Couleur: this.pick(row, ['color', 'Color', 'Couleur']) || '',
      TypeLigne: this.pick(row, ['linetype', 'Linetype', 'TypeLigne']) || '',
      EpaisseurLigne: this.pick(row, ['lineweight', 'Lineweight', 'EpaisseurLigne']) || '',
      EchelleTypeLigne: this.pick(row, ['linetypeScale', 'LinetypeScale', 'EchelleTypeLigne']) ?? '',
      LongueurTotale: this.pick(row, ['totalLength', 'LongueurTotale', 'length']) ?? '',
      SurfaceTotale: this.pick(row, ['totalArea', 'SurfaceTotale', 'area']) ?? '',
      Quantite: this.pick(row, ['Quantite', 'entityCount', 'count', 'Count', 'quantity', 'Qty']) ?? '',
      Description: this.pick(row, ['description', 'Description']) || '',
    };
    if (includeCoordinates) {
      base.X = x ?? '';
      base.Y = y ?? '';
      base.Z = z ?? '';
    }
    if (columns.length === 0) return base;
    const projected: Record<string, unknown> = {};
    for (const column of columns) {
      projected[column] = this.pick(base, [column, column.toLowerCase(), column.toUpperCase()]) ?? '';
    }
    return projected;
  }

  private buildSummarySheetRows(
    input: WorkflowPayload,
    sourceSummaryRows: Array<Record<string, unknown>>
  ): Array<Record<string, unknown>> {
    const raw = input.blocks.length > 0 ? input.blocks : sourceSummaryRows;
    return raw
      .filter((r) => this.isBlockSummaryRow(r) || Boolean(this.pick(r, ['name', 'blockName', 'Bloc'])))
      .map((r, idx) => ({
        Index: idx + 1,
        Bloc: String(this.pick(r, ['name', 'blockName', 'Bloc', 'Name']) || ''),
        Type: String(this.pick(r, ['type', 'Type', 'entityType']) || 'Static'),
        Quantite: this.asNum(this.pick(r, ['count', 'Count', 'total', 'Quantite'])) ?? 1,
      }))
      .filter((r) => Boolean(r.Bloc));
  }

  private async buildRows(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks | undefined,
    enrichCoordinatesFromCad: boolean
  ): Promise<{
    rows: Array<Record<string, unknown>>;
    extraSheets: Array<{ sheetName: string; rows: Array<Record<string, unknown>> }>;
    wantsCoordinates: boolean;
    profile: string;
    resolvedCoordCount: number;
    warning?: string;
  }> {
    const profile = this.normalizeProfile(cfg);
    const includeCoordinates = cfg.includeCoordinates !== false || profile === 'coordinates';
    const hasExplicitOnlyBlocks = typeof cfg.onlyBlocks === 'boolean';
    const hasBlockRows =
      input.blocks.length > 0 ||
      input.blockNames.length > 0 ||
      input.entities.some((e) => this.isBlockRow(e as unknown as Record<string, unknown>));
    const hasPointOrCurveRows = input.entities.some((e) =>
      /point|polyline|line|circle|arc|spline/i.test(String(e.entityType || ''))
    );
    const onlyBlocks =
      cfg.onlyBlocks === true
        ? !(profile === 'coordinates' && !hasBlockRows && hasPointOrCurveRows)
        : !hasExplicitOnlyBlocks && profile === 'coordinates' && hasBlockRows && !hasPointOrCurveRows;
    const groupBy = String(cfg.groupBy || (profile === 'quantities' ? 'blockName' : '')).trim();
    const columnsPreset = String(cfg.columnsPreset || (profile === 'auto' ? 'auto' : profile)).toLowerCase();
    const source = this.normalizeSource(cfg);
    let rows = this.selectSourceRows(cfg, input, profile, onlyBlocks);
    if (!rows.length && input.handles.length && includeCoordinates) {
      rows = input.handles.map((handle) => ({ Handle: handle, handle }));
    }
    const isDeferredBlockCheck = (row: Record<string, unknown>): boolean => {
      if (this.isBlockRow(row)) return true;
      const hasHandle = Boolean(this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']));
      const hasKnownType = Boolean(this.pick(row, ['entityType', 'type', 'Type']));
      return hasHandle && !hasKnownType;
    };
    if (onlyBlocks) rows = rows.filter(isDeferredBlockCheck);
    if (groupBy) rows = this.aggregateRows(rows, groupBy);

    const isBlockSummary = rows.length > 0 && rows.every((row) => this.isBlockSummaryRow(row));
    const wantsCoordinates = includeCoordinates && !groupBy && profile !== 'quantities';
    const summarySheetRows =
      (isBlockSummary || input.blocks.length > 0) && !groupBy && profile !== 'quantities'
        ? this.buildSummarySheetRows(input, isBlockSummary ? rows : input.blocks)
        : [];

    const { index: coordIndex, instances, defPoints, warnings } = await this.buildCoordIndex(
      Boolean(enrichCoordinatesFromCad && wantsCoordinates),
      rows,
      input,
      callbacks?.activeFile
    );

    if (onlyBlocks && rows.length > 0) {
      rows = rows.filter((row) => {
        if (this.isBlockRow(row)) return true;
        const h = this.normalizeHandle(this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']));
        return Boolean(h && this.getCoordEntry(coordIndex, h));
      });
    }

    let expandedFromBlocks = false;
    if (wantsCoordinates && (onlyBlocks || isBlockSummary) && rows.every((row) => !this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']))) {
      const targetNames = new Set(
        rows
          .map((row) => String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim().toLowerCase())
          .filter(Boolean)
      );
      if (enrichCoordinatesFromCad && instances.length > 0) {
        const matchedInstances = instances.filter((point) =>
          targetNames.size === 0 ||
          targetNames.has(String(point.name || point.blockName || '').trim().toLowerCase())
        );
        if (matchedInstances.length > 0) {
          rows = matchedInstances.map((point) => ({
            handle: point.handle || point.Handle,
            Handle: point.handle || point.Handle,
            blockName: point.name || point.blockName,
            Bloc: point.name || point.blockName,
            layer: point.layer || point.Layer,
            Calque: point.layer || point.Layer,
            entityType: point.type || point.Type || 'BlockReference',
            x: point.x ?? point.X,
            y: point.y ?? point.Y,
            z: point.z ?? point.Z,
          }));
          expandedFromBlocks = true;
        } else {
          warnings.push('Aucune occurrence géométrique trouvée dans le DWG pour les blocs filtrés.');
        }
      } else if (!enrichCoordinatesFromCad && isBlockSummary) {
        rows = SimulationDataFactory.buildBlockInstances(rows, callbacks?.simulationContext, 'SIM_BLK');
        expandedFromBlocks = true;
      } else if (enrichCoordinatesFromCad && instances.length === 0) {
        warnings.push('Points d’insertion CAD indisponibles — vérifiez AutoCAD / bridge CAD.');
      }
    }

    let columns: string[];
    if (columnsPreset === 'custom') {
      columns = this.parseCustomColumns(cfg.customColumns);
    } else if (columnsPreset === 'auto') {
      if (profile === 'coordinates') {
        columns = this.getPresetColumns('coordinates', includeCoordinates);
      } else if (profile === 'quantities' || groupBy) {
        columns = this.getPresetColumns('quantities', false);
      } else if (expandedFromBlocks || (rows.length > 0 && rows.every((r) => this.isBlockRow(r)) && (onlyBlocks || (input.blocks.length > 0 && input.entities.length === 0)))) {
        columns = this.getPresetColumns('coordinates', includeCoordinates);
      } else if (rows.length > 0 && rows.some((r) => r.totalLength !== undefined || r.totalArea !== undefined)) {
        columns = this.getPresetColumns('takeoff', false);
      } else if (rows.length > 0 && rows.every((r) => 'Metrique' in r && 'Valeur' in r)) {
        columns = ['Index', 'Metrique', 'Valeur'];
      } else if (source === 'layers' || (input.layers.length > 0 && rows === input.layers)) {
        columns = this.getPresetColumns('layers', false);
      } else {
        columns = this.getPresetColumns('entities', includeCoordinates);
      }
    } else {
      columns = this.getPresetColumns(columnsPreset, includeCoordinates);
    }

    if ((profile === 'quantities' || groupBy) && columns.length === 0) {
      columns = this.getPresetColumns('quantities', false);
    }

    const projected = rows.map((row, index) =>
      this.projectRow(row, index, columns, coordIndex, defPoints, includeCoordinates)
    );
    const resolvedCoordCount = includeCoordinates
      ? projected.filter((r) => this.asNum(r.X) !== undefined && this.asNum(r.Y) !== undefined).length
      : 0;

    if (wantsCoordinates && projected.length > 0 && resolvedCoordCount === 0 && enrichCoordinatesFromCad) {
      const hasBlockRows = projected.some((r) => Boolean(r.Bloc) || /block|insert/i.test(String(r.Type || '')));
      if (hasBlockRows || profile === 'coordinates') {
        warnings.push('Aucune coordonnée X/Y/Z résolue depuis AutoCAD (vérifiez la connexion DWG ou mettez à jour le plugin).');
      }
    }

    const extraSheets: Array<{ sheetName: string; rows: Array<Record<string, unknown>> }> = [];
    if (summarySheetRows.length > 0 && (expandedFromBlocks || profile === 'coordinates' || onlyBlocks)) {
      extraSheets.push({ sheetName: 'Synthese_Blocs', rows: summarySheetRows });
    }

    return {
      rows: projected,
      extraSheets,
      wantsCoordinates,
      profile,
      resolvedCoordCount,
      warning: warnings.length > 0 ? Array.from(new Set(warnings)).join(' ') : undefined,
    };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks?: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, wantsCoordinates, profile, resolvedCoordCount } = await this.buildRows(
      cfg,
      input,
      callbacks,
      false
    );
    const label = profile === 'coordinates' ? 'coordonnées' : profile === 'quantities' ? 'quantitatif' : 'données';
    const format = cfg.format === 'csv' ? 'CSV' : 'Excel (.xlsx)';
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Exporterait ${rows.length} ligne(s) (${label}) vers ${format}${wantsCoordinates ? ` avec coordonnées (${resolvedCoordCount}/${rows.length} X/Y/Z)` : ''}.`,
      processedCount: rows.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, extraSheets, wantsCoordinates, profile, resolvedCoordCount, warning } = await this.buildRows(
      cfg,
      input,
      callbacks,
      cfg.enrichCoordinates !== false
    );
    if (rows.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucune donnée à exporter (vérifie la source du flux et les filtres).',
        detail: warning,
        processedCount: 0,
      };
    }

    const defaultPrefix = profile === 'coordinates' ? 'KJL_Coordonnees_Blocs'
      : profile === 'quantities' ? 'KJL_Quantitatif' : 'KJL_Workflow_Export';
    const prefixRaw = PayloadUtils.interpolateVars(String(cfg.filePrefix || defaultPrefix), input, callbacks.activeFile);
    const prefix = prefixRaw.replace(/[^\w\-]+/g, '_') || 'KJL_Export';
    const format: 'xlsx' | 'csv' = cfg.format === 'csv' ? 'csv' : 'xlsx';
    const sheetName = profile === 'coordinates' ? 'Coordonnees'
      : profile === 'quantities' ? 'Quantitatif' : 'Workflow_CAD';
    this.spreadsheetExporter.exportRows({
      rows,
      sheetName,
      fileName: `${prefix}_${new Date().toISOString().slice(0, 10)}.${format}`,
      format,
      extraSheets: format === 'xlsx' ? extraSheets : undefined,
    });

    const label = profile === 'coordinates' ? ', coordonnées blocs' : profile === 'quantities' ? ', quantitatif' : '';
    const coordSuffix = wantsCoordinates ? `, ${resolvedCoordCount}/${rows.length} X/Y/Z` : '';
    return {
      output: input,
      branchTaken: 'out',
      message: `Fichier ${format.toUpperCase()} téléchargé (${rows.length} ligne(s)${label}${coordSuffix}).`,
      detail: warning,
      processedCount: rows.length,
    };
  }
}

export class SummaryReportStrategy implements INodeStrategy {
  public readonly nodeType = 'output_summary_report' as const;

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const title = PayloadUtils.interpolateVars(
      String(cfg.title || 'Bilan Workflow'),
      input,
      callbacks.activeFile
    );
    const count = input.count || input.summaryRows.length;
    return {
      output: input,
      branchTaken: 'out',
      message: `${title} — ${count} élément(s) consolidé(s).`,
      processedCount: count,
    };
  }
}

export function createOutputNodeStrategies(
  cadGateway: ICadGateway = CADService,
  spreadsheetExporter: ISpreadsheetExporter = new XlsxSpreadsheetExporter()
): INodeStrategy[] {
  return [
    new CadTableStrategy(cadGateway),
    new ZoomEntitiesStrategy(cadGateway),
    new ExportExcelStrategy(cadGateway, spreadsheetExporter),
    new SummaryReportStrategy(),
  ];
}
