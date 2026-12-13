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

  private async buildRows(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    enrichCoordinatesFromCad: boolean
  ): Promise<{ rows: Array<Record<string, any>>; wantsCoordinates: boolean }> {
    const exportProfile = String(cfg.exportProfile || 'auto').trim().toLowerCase();
    const wantsCoordinates =
      exportProfile === 'coordinates' || /coord/i.test(String(cfg.filePrefix || ''));

    const sourceRows =
      wantsCoordinates && input.entities.length > 0
        ? input.entities
        : wantsCoordinates && input.handles.length > 0
          ? input.handles.map((h) => ({ handle: h }))
          : input.summaryRows.length > 0
            ? input.summaryRows
            : input.entities.length > 0
              ? input.entities
              : input.blocks.length > 0
                ? input.blocks
                : input.layers.length > 0
                  ? input.layers
                  : input.handles.map((h) => ({ Handle: h }));

    if (!wantsCoordinates) {
      return { rows: sourceRows, wantsCoordinates };
    }

    const asNum = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };
    const pick = (obj: any, keys: string[]) => {
      for (const k of keys) {
        if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
      }
      return undefined;
    };

    const coordIndex = new Map<
      string,
      { x?: number; y?: number; z?: number; name?: string; layer?: string }
    >();
    if (enrichCoordinatesFromCad) {
      try {
        const pts = await this.cadGateway.getBlockInsertionPoints({ includeXrefs: false });
        const list = Array.isArray(pts)
          ? pts
          : Array.isArray((pts as any)?.items)
            ? (pts as any).items
            : [];
        for (const p of list as any[]) {
          const handle = String(p?.handle || p?.Handle || '').trim().toUpperCase();
          if (!handle) continue;
          coordIndex.set(handle, {
            x: asNum(p?.x ?? p?.X ?? p?.position?.x),
            y: asNum(p?.y ?? p?.Y ?? p?.position?.y),
            z: asNum(p?.z ?? p?.Z ?? p?.position?.z),
            name: String(p?.name || p?.blockName || p?.BlockName || ''),
            layer: String(p?.layer || p?.Layer || ''),
          });
        }
      } catch {
        // keep best-effort export without coordinates enrichment
      }
    }

    let rows: Array<Record<string, any>> = sourceRows.map((r: any, idx: number) => {
      const handle = String(pick(r, ['handle', 'Handle', 'HANDLE', 'id']) || '').trim();
      const fromIdx = coordIndex.get(handle.toUpperCase());
      const x = asNum(pick(r, ['x', 'X', 'posX', 'positionX', 'east', 'Easting']));
      const y = asNum(pick(r, ['y', 'Y', 'posY', 'positionY', 'north', 'Northing']));
      const z = asNum(pick(r, ['z', 'Z', 'posZ', 'positionZ', 'elevation', 'Elevation']));
      return {
        Index: idx + 1,
        Handle: handle || '',
        Type: String(
          pick(r, ['entityType', 'type', 'Type']) || (fromIdx ? 'BlockReference' : '')
        ),
        Bloc: String(pick(r, ['blockName', 'name', 'Bloc', 'Name']) || fromIdx?.name || ''),
        Calque: String(pick(r, ['layer', 'Layer', 'Calque']) || fromIdx?.layer || ''),
        X: x ?? fromIdx?.x ?? '',
        Y: y ?? fromIdx?.y ?? '',
        Z: z ?? fromIdx?.z ?? '',
      };
    });

    if (rows.length === 0 && input.handles.length > 0) {
      rows = input.handles.map((h, idx) => {
        const info = coordIndex.get(h.toUpperCase());
        return {
          Index: idx + 1,
          Handle: h,
          Type: info ? 'BlockReference' : '',
          Bloc: info?.name || '',
          Calque: info?.layer || '',
          X: info?.x ?? '',
          Y: info?.y ?? '',
          Z: info?.z ?? '',
        };
      });
    }

    return { rows, wantsCoordinates };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, wantsCoordinates } = await this.buildRows(cfg, input, false);
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Exporterait ${rows.length} ligne(s) vers ${cfg.format === 'csv' ? 'CSV' : 'Excel (.xlsx)'}${wantsCoordinates ? ' (coordonnées)' : ''}.`,
      processedCount: rows.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { rows, wantsCoordinates } = await this.buildRows(cfg, input, true);

    if (rows.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucune donnée à exporter.',
        processedCount: 0,
      };
    }

    const prefixRaw = PayloadUtils.interpolateVars(
      String(
        cfg.filePrefix || (wantsCoordinates ? 'KJL_Coordonnees_Export' : 'KJL_Workflow_Export')
      ),
      input,
      callbacks.activeFile
    );
    const prefix = prefixRaw.replace(/[^\w\-]+/g, '_');
    const ext: 'xlsx' | 'csv' = cfg.format === 'csv' ? 'csv' : 'xlsx';
    this.spreadsheetExporter.exportRows({
      rows,
      sheetName: wantsCoordinates ? 'Coordonnees' : 'Workflow_CAD',
      fileName: `${prefix}_${new Date().toISOString().slice(0, 10)}.${ext}`,
      format: ext,
    });

    return {
      output: input,
      branchTaken: 'out',
      message: `Fichier ${ext.toUpperCase()} téléchargé (${rows.length} ligne(s)${wantsCoordinates ? ', coordonnées' : ''}).`,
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
