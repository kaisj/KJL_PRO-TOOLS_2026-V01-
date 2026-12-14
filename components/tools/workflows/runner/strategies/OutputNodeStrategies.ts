import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import {
  XlsxSpreadsheetExporter,
  type ISpreadsheetExporter,
} from '../../ports/ISpreadsheetExporter';
import type { WorkflowNode, WorkflowPayload } from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class CadTableStrategy implements INodeStrategy {
  public readonly nodeType = 'output_cad_table' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private prepareTable(
    cfg: Record<string, any>,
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

    const normalizedRows = rawRows.slice(0, 500).map((r: any, idx: number) => ({
      name: String(
        r?.name ??
          r?.blockName ??
          (r?.handle ? `${r?.entityType || 'Entité'} (${r.handle})` : r?.layer) ??
          `Ligne ${idx + 1}`
      ),
      count: String(r?.count ?? r?.total ?? r?.entityType ?? r?.totalLength ?? '1'),
      type: String(r?.type ?? r?.layer ?? r?.color ?? 'Entité'),
    }));

    const title = PayloadUtils.interpolateVars(
      String(cfg.title || 'Synthèse Workflow KJL'),
      input,
      activeFile
    );

    return { normalizedRows, title };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const { normalizedRows, title } = this.prepareTable(
      node.config || {},
      input,
      callbacks.activeFile
    );
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Insérerait un Tableau AutoCAD « ${title} » (${normalizedRows.length} ligne(s)).`,
      processedCount: normalizedRows.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { normalizedRows, title } = this.prepareTable(cfg, input, callbacks.activeFile);

    if (normalizedRows.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucune donnée à insérer dans le Tableau AutoCAD.',
        processedCount: 0,
      };
    }

    const res = await this.cadGateway.createCADTable(normalizedRows, {
      title,
      headerName: String(cfg.headerName || 'Élément / Calque'),
      headerCount: String(cfg.headerCount || 'Valeur / Qté'),
      headerType: String(cfg.headerType || 'Détail / Type'),
    });
    if (res && res.success === false) {
      throw new Error(res.error || 'Création du tableau AutoCAD impossible.');
    }

    return {
      output: input,
      branchTaken: 'out',
      message: `Tableau AutoCAD « ${title} » inséré (${normalizedRows.length} ligne(s)).`,
      processedCount: normalizedRows.length,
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

  private pick(obj: any, keys: string[]): unknown {
    for (const key of keys) {
      if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
    }
    return undefined;
  }

  private asNum(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  }

  private parseCustomColumns(raw: unknown): string[] {
    return String(raw || '').split(/[\n,;]+/).map((column) => column.trim()).filter(Boolean);
  }

  private normalizeProfile(cfg: Record<string, any>): 'auto' | 'coordinates' | 'quantities' | 'custom' {
    const profile = String(cfg.exportProfile || 'auto').trim().toLowerCase();
    return profile === 'coordinates' || profile === 'quantities' || profile === 'custom'
      ? profile
      : 'auto';
  }

  private normalizeSource(
    cfg: Record<string, any>
  ): 'auto' | 'entities' | 'summaryRows' | 'blocks' | 'layers' | 'handles' {
    const source = String(cfg.dataSource || 'auto').trim();
    return source === 'entities' || source === 'summaryRows' || source === 'blocks' ||
      source === 'layers' || source === 'handles'
      ? source
      : 'auto';
  }

  private selectSourceRows(cfg: Record<string, any>, input: WorkflowPayload): Array<Record<string, any>> {
    const handles = input.handles.map((handle) => ({ Handle: handle, handle }));
    const sources: Record<string, Array<Record<string, any>>> = {
      entities: input.entities as Array<Record<string, any>>,
      summaryRows: input.summaryRows,
      blocks: input.blocks,
      layers: input.layers,
      handles,
    };
    const requested = this.normalizeSource(cfg);
    if (requested !== 'auto') return sources[requested] || [];
    return input.summaryRows.length ? input.summaryRows
      : input.entities.length ? input.entities as Array<Record<string, any>>
      : input.blocks.length ? input.blocks
      : input.layers.length ? input.layers
      : handles;
  }

  private isBlockRow(row: Record<string, any>): boolean {
    const type = String(this.pick(row, ['entityType', 'type', 'Type']) || '').toUpperCase();
    const name = String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim();
    return type.includes('INSERT') || type.includes('BLOCK') || Boolean(name);
  }

  private aggregateRows(rows: Array<Record<string, any>>, groupBy: string): Array<Record<string, any>> {
    const aliases: Record<string, string[]> = {
      blockName: ['blockName', 'Bloc', 'name', 'Name'],
      layer: ['layer', 'Layer', 'Calque'],
      entityType: ['entityType', 'type', 'Type'],
      name: ['name', 'Name', 'blockName', 'Bloc'],
    };
    const keys = aliases[groupBy] || [groupBy, groupBy.toLowerCase(), groupBy.toUpperCase()];
    const groups = new Map<string, { sample: Record<string, any>; count: number }>();
    for (const row of rows) {
      const key = String(this.pick(row, keys) ?? '(vide)').trim() || '(vide)';
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { sample: row, count: 1 });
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

  private async buildCoordIndex(
    enabled: boolean
  ): Promise<{ index: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>; instances: Array<Record<string, any>> }> {
    const index = new Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string; type?: string; handle?: string }>();
    let instances: Array<Record<string, any>> = [];
    if (!enabled) return { index, instances };
    try {
      const response = await this.cadGateway.getBlockInsertionPoints({ includeXrefs: false, allInstances: true });
      instances = Array.isArray(response)
        ? response
        : Array.isArray((response as any)?.items) ? (response as any).items : [];
      for (const point of instances) {
        const handle = String(point?.handle || point?.Handle || '').trim().toUpperCase();
        if (!handle) continue;
        index.set(handle, {
          x: this.asNum(point?.x ?? point?.X ?? point?.position?.x),
          y: this.asNum(point?.y ?? point?.Y ?? point?.position?.y),
          z: this.asNum(point?.z ?? point?.Z ?? point?.position?.z),
          name: String(point?.name || point?.blockName || point?.BlockName || ''),
          layer: String(point?.layer || point?.Layer || ''),
          type: String(point?.type || point?.Type || ''),
          handle,
        });
      }
    } catch {
      // Coordinate enrichment is best-effort; preserve the source rows.
    }
    return { index, instances };
  }

  private getPresetColumns(preset: string, includeCoordinates: boolean): string[] {
    const coordinates = includeCoordinates ? ['X', 'Y', 'Z'] : [];
    switch (preset) {
      case 'coordinates': return ['Index', 'Handle', 'Type', 'Bloc', 'Calque', ...coordinates];
      case 'quantities': return ['Index', 'Bloc', 'Calque', 'Quantite'];
      case 'entities': return ['Index', 'Handle', 'Type', 'Bloc', 'Calque', 'Couleur', 'TypeLigne', 'EpaisseurLigne', 'EchelleTypeLigne', ...coordinates];
      case 'blocks': return ['Index', 'Bloc', 'Quantite', 'Calque', 'Handle', ...coordinates];
      case 'layers': return ['Index', 'Calque', 'Description', 'Couleur', 'TypeLigne', 'EpaisseurLigne', 'Quantite'];
      default: return [];
    }
  }

  private projectRow(
    row: Record<string, any>,
    index: number,
    columns: string[],
    coordIndex: Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string }>,
    includeCoordinates: boolean
  ): Record<string, any> {
    const handle = String(this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']) || '').trim();
    const point = coordIndex.get(handle.toUpperCase());
    const x = this.asNum(this.pick(row, ['x', 'X', 'posX', 'positionX', 'east', 'Easting'])) ?? point?.x;
    const y = this.asNum(this.pick(row, ['y', 'Y', 'posY', 'positionY', 'north', 'Northing'])) ?? point?.y;
    const z = this.asNum(this.pick(row, ['z', 'Z', 'posZ', 'positionZ', 'elevation', 'Elevation'])) ?? point?.z;
    const base: Record<string, any> = {
      ...row,
      Index: index + 1,
      Handle: handle,
      Type: this.pick(row, ['entityType', 'type', 'Type']) || (point ? 'BlockReference' : ''),
      Bloc: this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || point?.name || '',
      Calque: this.pick(row, ['layer', 'Layer', 'Calque']) || point?.layer || '',
      Couleur: this.pick(row, ['color', 'Color', 'Couleur']) || '',
      TypeLigne: this.pick(row, ['linetype', 'Linetype', 'TypeLigne']) || '',
      EpaisseurLigne: this.pick(row, ['lineweight', 'Lineweight', 'EpaisseurLigne']) || '',
      EchelleTypeLigne: this.pick(row, ['linetypeScale', 'LinetypeScale', 'EchelleTypeLigne']) ?? '',
      Quantite: this.pick(row, ['Quantite', 'count', 'Count', 'quantity', 'Qty']) ?? '',
      Description: this.pick(row, ['description', 'Description']) || '',
    };
    if (includeCoordinates) {
      base.X = x ?? '';
      base.Y = y ?? '';
      base.Z = z ?? '';
    }
    if (columns.length === 0) return base;
    const projected: Record<string, any> = {};
    for (const column of columns) {
      projected[column] = this.pick(base, [column, column.toLowerCase(), column.toUpperCase()]) ?? '';
    }
    return projected;
  }

  private async buildRows(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    enrichCoordinatesFromCad: boolean
  ): Promise<{ rows: Array<Record<string, any>>; wantsCoordinates: boolean; profile: string }> {
    const profile = this.normalizeProfile(cfg);
    const includeCoordinates = cfg.includeCoordinates !== false || profile === 'coordinates';
    const onlyBlocks = Boolean(cfg.onlyBlocks) || profile === 'coordinates';
    const groupBy = String(cfg.groupBy || (profile === 'quantities' ? 'blockName' : '')).trim();
    const columnsPreset = String(cfg.columnsPreset || (profile === 'auto' ? 'auto' : profile)).toLowerCase();
    const source = this.normalizeSource(cfg);
    let rows = this.selectSourceRows(cfg, input);
    if (!rows.length && input.handles.length && includeCoordinates) {
      rows = input.handles.map((handle) => ({ Handle: handle, handle }));
    }
    if (onlyBlocks) rows = rows.filter((row) => this.isBlockRow(row));
    if (groupBy) rows = this.aggregateRows(rows, groupBy);

    const { index: coordIndex, instances } = await this.buildCoordIndex(Boolean(enrichCoordinatesFromCad && includeCoordinates));
    // Block scans return one summary per definition; export actual insertions instead.
    const isBlockSummary = rows.length > 0 && rows.every((row) => {
      const type = String(this.pick(row, ['entityType', 'type', 'Type']) || '').toLowerCase();
      return !this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']) &&
        this.pick(row, ['count', 'Count', 'total']) !== undefined &&
        (type === 'static' || type === 'dynamic' || type.includes('block'));
    });
    if (includeCoordinates && (onlyBlocks || isBlockSummary) && instances.length && rows.every((row) => !this.pick(row, ['handle', 'Handle', 'HANDLE', 'id']))) {
      const blockNames = new Set(rows.map((row) =>
        String(this.pick(row, ['blockName', 'Bloc', 'name', 'Name']) || '').trim().toLowerCase()
      ).filter(Boolean));
      rows = instances.filter((point) => blockNames.has(String(point.name || point.blockName || '').trim().toLowerCase()))
        .map((point) => ({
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
    }
    let columns = columnsPreset === 'custom'
      ? this.parseCustomColumns(cfg.customColumns)
      : columnsPreset === 'auto'
        ? profile === 'coordinates'
          ? this.getPresetColumns('coordinates', includeCoordinates)
          : profile === 'quantities' || groupBy ? this.getPresetColumns('quantities', false) : []
        : this.getPresetColumns(columnsPreset, includeCoordinates);
    if ((profile === 'quantities' || groupBy) && columns.length === 0) {
      columns = this.getPresetColumns('quantities', false);
    }
    const projected = rows.map((row, index) => this.projectRow(row, index, columns, coordIndex, includeCoordinates));
    return { rows: projected, wantsCoordinates: includeCoordinates, profile };
  }

  public async simulate(node: WorkflowNode, input: WorkflowPayload): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, wantsCoordinates, profile } = await this.buildRows(cfg, input, false);
    const label = profile === 'coordinates' ? 'coordonnées' : profile === 'quantities' ? 'quantitatif' : 'données';
    const format = cfg.format === 'csv' ? 'CSV' : 'Excel (.xlsx)';
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Exporterait ${rows.length} ligne(s) (${label}) vers ${format}${wantsCoordinates ? ' avec coordonnées' : ''}.`,
      processedCount: rows.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, wantsCoordinates, profile } = await this.buildRows(cfg, input, cfg.enrichCoordinates !== false);
    if (rows.length === 0) {
      return { output: input, branchTaken: 'out', message: 'Aucune donnée à exporter (vérifie la source du flux et les filtres).', processedCount: 0 };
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
    });

    const label = profile === 'coordinates' ? ', coordonnées blocs' : profile === 'quantities' ? ', quantitatif' : '';
    return {
      output: input,
      branchTaken: 'out',
      message: `Fichier ${format.toUpperCase()} téléchargé (${rows.length} ligne(s)${label}${wantsCoordinates ? ', X/Y/Z' : ''}).`,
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
