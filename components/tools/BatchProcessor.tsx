import React, { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  Palette,
  Type as TypeIcon,
  PenTool,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Play,
  X,
  Plus,
  Trash2,
  Crosshair,
  Search,
  RefreshCw,
  ZoomIn,
  CheckSquare,
  Square,
  Sliders,
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';
import { workspaceStore } from '../../utils/workspaceStore';
import { aciHex } from '../../utils/blockHighlightColors';
import LayerComboSelector, { SelectableLayerItem } from './LayerComboSelector';

interface BatchProcessorProps {
  activeFile?: string;
  isConnected?: boolean;
  isActive?: boolean;
}

interface BatchTargetEntity {
  handle: string;
  selected: boolean;
  entityType: string;
  layer: string;
  color: string;
  linetype: string;
  lineweight: string;
  linetypeScale?: number;
  blockName?: string | null;
}

interface BatchProcessResult {
  success: boolean;
  processed: number;
  errorCount: number;
  results: Array<{
    handle: string;
    entityType: string;
    layer: string;
    color?: string;
    linetype?: string;
    lineweight?: string;
    linetypeScale?: number;
    modifications: string[];
    message?: string | null;
  }>;
  errors: Array<{
    handle: string;
    error: string;
  }>;
}

const VALID_AUTOCAD_LINEWEIGHTS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Ne pas modifier' },
  { value: 'ByLayer', label: 'DuCalque (ByLayer)' },
  { value: 'ByBlock', label: 'DuBloc (ByBlock)' },
  { value: 'ByLineWeightDefault', label: 'Par défaut AutoCAD' },
  { value: 'LineWeight000', label: '0.00 mm' },
  { value: 'LineWeight005', label: '0.05 mm' },
  { value: 'LineWeight009', label: '0.09 mm' },
  { value: 'LineWeight013', label: '0.13 mm' },
  { value: 'LineWeight015', label: '0.15 mm' },
  { value: 'LineWeight018', label: '0.18 mm' },
  { value: 'LineWeight020', label: '0.20 mm' },
  { value: 'LineWeight025', label: '0.25 mm' },
  { value: 'LineWeight030', label: '0.30 mm' },
  { value: 'LineWeight035', label: '0.35 mm' },
  { value: 'LineWeight040', label: '0.40 mm' },
  { value: 'LineWeight050', label: '0.50 mm' },
  { value: 'LineWeight053', label: '0.53 mm' },
  { value: 'LineWeight060', label: '0.60 mm' },
  { value: 'LineWeight070', label: '0.70 mm' },
  { value: 'LineWeight080', label: '0.80 mm' },
  { value: 'LineWeight090', label: '0.90 mm' },
  { value: 'LineWeight100', label: '1.00 mm' },
  { value: 'LineWeight106', label: '1.06 mm' },
  { value: 'LineWeight120', label: '1.20 mm' },
  { value: 'LineWeight140', label: '1.40 mm' },
  { value: 'LineWeight158', label: '1.58 mm' },
  { value: 'LineWeight200', label: '2.00 mm' },
  { value: 'LineWeight211', label: '2.11 mm (max AutoCAD)' },
];

const ENTITY_TYPE_FILTERS: Array<{ value: string; label: string }> = [
  { value: 'ALL', label: 'Tous les objets' },
  { value: 'POLYLINE', label: 'Polylignes' },
  { value: 'LINE', label: 'Lignes' },
  { value: 'CIRCLE', label: 'Cercles' },
  { value: 'ARC', label: 'Arcs' },
  { value: 'BLOCK', label: 'Blocs' },
  { value: 'TEXT', label: 'Textes / MText' },
  { value: 'HATCH', label: 'Hachures' },
  { value: 'DIMENSION', label: 'Cotations' },
  { value: 'MLEADER', label: 'Repères (MLeader)' },
  { value: 'SPLINE', label: 'Splines' },
];

const ACI_PRESETS = [
  { value: '', label: 'Ne pas modifier', hex: 'transparent' },
  { value: 'ByLayer', label: 'DuCalque (ByLayer)', hex: '#94a3b8' },
  { value: 'ByBlock', label: 'DuBloc (ByBlock)', hex: '#64748b' },
  { value: '1', label: '1 · Rouge', hex: '#ef4444' },
  { value: '2', label: '2 · Jaune', hex: '#eab308' },
  { value: '3', label: '3 · Vert', hex: '#22c55e' },
  { value: '4', label: '4 · Cyan', hex: '#06b6d4' },
  { value: '5', label: '5 · Bleu', hex: '#3b82f6' },
  { value: '6', label: '6 · Magenta', hex: '#a855f7' },
  { value: '7', label: '7 · Blanc / Noir', hex: '#cbd5e1' },
];

function normalizeLayers(raw: unknown): SelectableLayerItem[] {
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

const BatchProcessor: React.FC<BatchProcessorProps> = ({
  activeFile = '',
  isConnected = false,
  isActive = false,
}) => {
  const { addToast } = useToast();

  // Target entities & selection state
  const [targets, setTargets] = useState<BatchTargetEntity[]>([]);
  const [manualHandleInput, setManualHandleInput] = useState('');
  const [tableFilter, setTableFilter] = useState('');

  // AutoCAD Drawing Context (Layers + Linetypes)
  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>([
    'ByLayer',
    'ByBlock',
    'Continuous',
  ]);
  const [isRefreshingContext, setIsRefreshingContext] = useState(false);

  // Criteria query filters
  const [queryLayer, setQueryLayer] = useState('');
  const [queryEntityType, setQueryEntityType] = useState('ALL');
  const [queryBlockName, setQueryBlockName] = useState('');
  const [isSelectingCad, setIsSelectingCad] = useState(false);
  const [isQueryingCad, setIsQueryingCad] = useState(false);

  // Batch modification parameters
  const [layer, setLayer] = useState('');
  const [newLayerColor, setNewLayerColor] = useState('3');
  const [color, setColor] = useState('');
  const [linetype, setLinetype] = useState('');
  const [lineweight, setLineweight] = useState('');
  const [linetypeScale, setLinetypeScale] = useState('');

  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<BatchProcessResult | null>(null);

  const cacheSuffix = activeFile || 'default';

  // Hydrate existing layers & linetypes from workspaceStore / cache
  const hydrateContextFromCache = () => {
    const wsState = workspaceStore.getState();
    const matchesWs = !activeFile || wsState.cadFileName === activeFile;

    const layersData =
      (matchesWs ? workspaceStore.getSection('layers') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_layers_${cacheSuffix}`);
    setDrawingLayers(normalizeLayers(layersData));

    const wsLinetypes = matchesWs ? workspaceStore.getSection('linetypes') : undefined;
    if (Array.isArray(wsLinetypes) && wsLinetypes.length > 0) {
      setLinetypes(
        Array.from(
          new Set([
            'ByLayer',
            'ByBlock',
            ...wsLinetypes.filter((lt): lt is string => typeof lt === 'string' && lt.trim().length > 0),
          ])
        )
      );
    }
  };

  useEffect(() => {
    hydrateContextFromCache();
  }, [activeFile, isActive]);

  const refreshCadContext = async () => {
    setIsRefreshingContext(true);
    try {
      const [layersRaw, linetypesRaw] = await Promise.all([
        CADService.fetchLayers(),
        CADService.getLinetypes().catch(() => []),
      ]);
      const normLayers = normalizeLayers(layersRaw);
      setDrawingLayers(normLayers);
      if (Array.isArray(layersRaw) && layersRaw.length > 0) {
        writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, layersRaw);
        workspaceStore.updateSection('layers', layersRaw, activeFile);
      }

      if (Array.isArray(linetypesRaw) && linetypesRaw.length > 0) {
        const cleanLt = linetypesRaw.filter(
          (lt): lt is string => typeof lt === 'string' && lt.trim().length > 0
        );
        const merged = Array.from(new Set(['ByLayer', 'ByBlock', ...cleanLt]));
        setLinetypes(merged);
        workspaceStore.updateSection('linetypes', cleanLt, activeFile);
      }
      addToast(`${normLayers.length} calque(s) actualisé(s) depuis AutoCAD.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Lecture AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsRefreshingContext(false);
    }
  };

  const mergeTargets = (incoming: BatchTargetEntity[], replaceExisting = false) => {
    setTargets((prev) => {
      const map = new Map<string, BatchTargetEntity>(
        replaceExisting ? [] : prev.map((t) => [t.handle.toUpperCase(), t])
      );
      for (const item of incoming) {
        const key = item.handle.toUpperCase();
        map.set(key, item);
      }
      return Array.from(map.values());
    });
  };

  const handleSelectInAutoCAD = async () => {
    setIsSelectingCad(true);
    try {
      const res = await CADService.selectBatchObjects();
      const items: BatchTargetEntity[] = Array.isArray(res?.items)
        ? res.items.map((it: any) => ({
            handle: String(it.handle || ''),
            selected: true,
            entityType: String(it.entityType || 'Entity'),
            layer: String(it.layer || '0'),
            color: String(it.color || 'ByLayer'),
            linetype: String(it.linetype || 'ByLayer'),
            lineweight: String(it.lineweight || 'ByLayer'),
            linetypeScale: typeof it.linetypeScale === 'number' ? it.linetypeScale : 1,
            blockName: it.blockName || null,
          }))
        : [];
      if (items.length === 0) {
        addToast('Aucun objet sélectionné dans AutoCAD.', 'warning');
        return;
      }
      mergeTargets(items, false);
      setResult(null);
      addToast(`${items.length} objet(s) ajouté(s) depuis AutoCAD.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Sélection AutoCAD annulée ou impossible : ${msg}`, 'warning');
    } finally {
      setIsSelectingCad(false);
    }
  };

  const handleQueryAutoCAD = async () => {
    setIsQueryingCad(true);
    try {
      const res = await CADService.queryBatchObjects({
        layer: queryLayer.trim() || undefined,
        entityType: queryEntityType,
        blockName: queryBlockName.trim() || undefined,
        maxResults: 500,
      });
      const items: BatchTargetEntity[] = Array.isArray(res?.items)
        ? res.items.map((it: any) => ({
            handle: String(it.handle || ''),
            selected: true,
            entityType: String(it.entityType || 'Entity'),
            layer: String(it.layer || '0'),
            color: String(it.color || 'ByLayer'),
            linetype: String(it.linetype || 'ByLayer'),
            lineweight: String(it.lineweight || 'ByLayer'),
            linetypeScale: typeof it.linetypeScale === 'number' ? it.linetypeScale : 1,
            blockName: it.blockName || null,
          }))
        : [];
      if (items.length === 0) {
        addToast('Aucun objet correspondant aux critères dans le dessin actif.', 'info');
        return;
      }
      mergeTargets(items, false);
      setResult(null);
      addToast(
        res?.truncated
          ? `${items.length} objets chargés sur ${res.totalMatched} correspondances.`
          : `${items.length} objet(s) chargé(s) depuis le dessin.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Filtrage impossible : ${msg}`, 'error');
    } finally {
      setIsQueryingCad(false);
    }
  };

  const addManualHandles = () => {
    const tokens = manualHandleInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const incoming: BatchTargetEntity[] = tokens.map((handle) => ({
      handle,
      selected: true,
      entityType: 'Handle manuel',
      layer: '—',
      color: '—',
      linetype: '—',
      lineweight: '—',
    }));
    mergeTargets(incoming, false);
    setManualHandleInput('');
    setResult(null);
  };

  const selectedHandles = useMemo(
    () => targets.filter((t) => t.selected).map((t) => t.handle),
    [targets]
  );

  const filteredTargets = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter(
      (t) =>
        t.handle.toLowerCase().includes(q) ||
        t.entityType.toLowerCase().includes(q) ||
        t.layer.toLowerCase().includes(q) ||
        (t.blockName && t.blockName.toLowerCase().includes(q))
    );
  }, [targets, tableFilter]);

  const existingLayerSet = useMemo(
    () => new Set(drawingLayers.map((l) => l.name.toLowerCase())),
    [drawingLayers]
  );

  const handleToggleAll = () => {
    const allSelected = targets.length > 0 && targets.every((t) => t.selected);
    setTargets((prev) => prev.map((t) => ({ ...t, selected: !allSelected })));
  };

  const handleBatchProcess = async () => {
    if (selectedHandles.length === 0) {
      addToast('Sélectionnez au moins un objet cible.', 'warning');
      return;
    }

    const parsedScale = linetypeScale.trim() ? Number(linetypeScale.replace(',', '.')) : undefined;
    if (linetypeScale.trim() && (!Number.isFinite(parsedScale) || (parsedScale ?? 0) <= 0)) {
      addToast("L'échelle du type de ligne doit être un nombre positif.", 'warning');
      return;
    }

    if (!layer.trim() && !color.trim() && !linetype.trim() && !lineweight && parsedScale === undefined) {
      addToast('Spécifiez au moins une modification à appliquer.', 'warning');
      return;
    }

    setIsProcessing(true);
    setResult(null);

    try {
      const response = (await CADService.batchProcessObjects({
        handles: selectedHandles,
        layer: layer.trim() || undefined,
        newLayerColor:
          layer.trim() && !existingLayerSet.has(layer.trim().toLowerCase())
            ? newLayerColor
            : undefined,
        color: color.trim() || undefined,
        linetype: linetype.trim() || undefined,
        lineweight: lineweight || undefined,
        linetypeScale: parsedScale,
      })) as BatchProcessResult;

      setResult(response);

      // Update local target table rows with newly applied properties
      if (Array.isArray(response?.results) && response.results.length > 0) {
        const byHandle = new Map(
          response.results.map((r) => [r.handle.toUpperCase(), r])
        );
        setTargets((prev) =>
          prev.map((t) => {
            const updated = byHandle.get(t.handle.toUpperCase());
            if (!updated) return t;
            return {
              ...t,
              entityType: updated.entityType || t.entityType,
              layer: updated.layer || t.layer,
              color: updated.color || t.color,
              linetype: updated.linetype || t.linetype,
              lineweight: updated.lineweight || t.lineweight,
              linetypeScale:
                typeof updated.linetypeScale === 'number'
                  ? updated.linetypeScale
                  : t.linetypeScale,
            };
          })
        );
      }

      if (layer.trim() && !existingLayerSet.has(layer.trim().toLowerCase())) {
        CADService.fetchLayers()
          .then((fresh) => {
            setDrawingLayers(normalizeLayers(fresh));
            if (Array.isArray(fresh) && fresh.length > 0) {
              writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, fresh);
              workspaceStore.updateSection('layers', fresh, activeFile);
            }
          })
          .catch(() => {});
      }

      if (response?.success) {
        addToast(
          `Batch terminé : ${response.processed} objet(s) traité(s), ${response.errorCount} erreur(s).`,
          response.errorCount > 0 ? 'warning' : 'success'
        );
      } else {
        addToast('Erreur lors du traitement batch AutoCAD.', 'error');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Traitement batch impossible : ${msg}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const clearForm = () => {
    setTargets([]);
    setManualHandleInput('');
    setLayer('');
    setColor('');
    setLinetype('');
    setLineweight('');
    setLinetypeScale('');
    setResult(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Sliders className="w-5 h-5 text-emerald-500" />
            Traitement par lot (Batch Processing CAD)
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{activeFile || 'Aucun dessin actif'}</span>
            <span aria-hidden="true">·</span>
            <span>{targets.length} objet(s) chargé(s)</span>
            <span aria-hidden="true">·</span>
            <span>{selectedHandles.length} actif(s)</span>
            <span aria-hidden="true">·</span>
            <span>{drawingLayers.length} calque(s)</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshCadContext}
            disabled={isRefreshingContext}
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw size={14} className={isRefreshingContext ? 'animate-spin text-emerald-500' : ''} />
            Actualiser calques / lignes
          </button>
          <button
            type="button"
            onClick={clearForm}
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-red-500/60 hover:text-red-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <X size={14} />
            Réinitialiser
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Object Acquisition & Target Table */}
        <div className="lg:col-span-7 space-y-6">
          {/* Acquisition Controls */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  1. Sélection des objets AutoCAD
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Capturez votre sélection active AutoCAD, filtrez par calque/type ou collez des handles.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSelectInAutoCAD}
                disabled={isSelectingCad}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isSelectingCad ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Crosshair size={14} />
                )}
                Sélectionner dans AutoCAD
              </button>
            </div>

            {/* Filter query bar */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Filtrer par calque
                </label>
                <LayerComboSelector
                  value={queryLayer}
                  onChange={setQueryLayer}
                  layers={drawingLayers}
                  showNewBadge={false}
                  placeholder="Tous (*)"
                  inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Type d’entité
                </label>
                <select
                  value={queryEntityType}
                  onChange={(e) => setQueryEntityType(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  {ENTITY_TYPE_FILTERS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Nom de bloc (opt.)
                </label>
                <input
                  type="text"
                  value={queryBlockName}
                  onChange={(e) => setQueryBlockName(e.target.value)}
                  placeholder="Ex: PT*"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                onClick={handleQueryAutoCAD}
                disabled={isQueryingCad}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isQueryingCad ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                Charger du dessin
              </button>
            </div>

            {/* Manual/Paste handles bar */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2">
              <input
                type="text"
                value={manualHandleInput}
                onChange={(e) => setManualHandleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addManualHandles();
                  }
                }}
                placeholder="Ou coller des handles séparés par espace/virgule (ex: 1F2A, 1F2B)..."
                className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={addManualHandles}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus size={14} />
                Ajouter
              </button>
            </div>
          </div>

          {/* Target Entities Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                Objets cibles ({selectedHandles.length} / {targets.length} sélectionné(s))
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  placeholder="Filtrer la liste..."
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                {targets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargets([])}
                    className="text-xs text-slate-500 hover:text-red-500 transition-colors whitespace-nowrap"
                  >
                    Vider
                  </button>
                )}
              </div>
            </div>

            {targets.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Aucun objet chargé. Utilisez « Sélectionner dans AutoCAD » ou « Charger du dessin » ci-dessus.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[360px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 sticky top-0 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left w-9">
                        <button type="button" onClick={handleToggleAll}>
                          {targets.every((t) => t.selected) ? (
                            <CheckSquare size={14} className="text-emerald-500" />
                          ) : (
                            <Square size={14} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 text-left">Handle</th>
                      <th className="px-3 py-2 text-left">Type / Bloc</th>
                      <th className="px-3 py-2 text-left">Calque</th>
                      <th className="px-3 py-2 text-left">Couleur</th>
                      <th className="px-3 py-2 text-left">Ligne</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredTargets.slice(0, 300).map((item) => (
                      <tr
                        key={item.handle}
                        className={
                          item.selected
                            ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            : 'opacity-45'
                        }
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setTargets((prev) =>
                                prev.map((t) =>
                                  t.handle === item.handle
                                    ? { ...t, selected: e.target.checked }
                                    : t
                                )
                              )
                            }
                            className="accent-emerald-500 rounded"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono text-emerald-600 dark:text-emerald-400">
                          {item.handle}
                        </td>
                        <td className="px-3 py-2 text-slate-800 dark:text-slate-200">
                          <span>{item.entityType}</span>
                          {item.blockName && (
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                              ({item.blockName})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                          {item.layer}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                          {item.color}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">
                          {item.linetype}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                CADService.zoomEntity({
                                  handle: item.handle,
                                  expectedDocument: activeFile,
                                  bringToFront: true,
                                }).catch((err) =>
                                  addToast(`Zoom impossible : ${err?.message || err}`, 'error')
                                )
                              }
                              title="Zoomer sur cet objet dans AutoCAD"
                              className="p-1 text-slate-400 hover:text-emerald-500 transition-colors"
                            >
                              <ZoomIn size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setTargets((prev) =>
                                  prev.filter((t) => t.handle !== item.handle)
                                )
                              }
                              title="Retirer"
                              className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Property Modifications */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                2. Propriétés à appliquer en lot
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Laissez vide les propriétés que vous souhaitez conserver inchangées.
              </p>
            </div>

            <div className="space-y-4">
              {/* Layer */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Layers size={13} className="text-emerald-500" />
                  Calque (existant ou nouveau)
                </label>
                <LayerComboSelector
                  value={layer}
                  onChange={setLayer}
                  layers={drawingLayers}
                  onRefresh={refreshCadContext}
                  isRefreshing={isRefreshingContext}
                  placeholder="Laisser inchangé, choisir ou taper..."
                />
                {layer.trim() && !existingLayerSet.has(layer.trim().toLowerCase()) && layer.trim() !== '0' && (
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                    <span>Couleur du nouveau calque :</span>
                    <input
                      type="number"
                      min={1}
                      max={255}
                      value={newLayerColor}
                      onChange={(e) => setNewLayerColor(e.target.value)}
                      className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-2 py-0.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                )}
              </div>

              {/* Color */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Palette size={13} className="text-emerald-500" />
                  Couleur (ByLayer, ByBlock ou ACI 1–255)
                </label>
                <div className="flex items-center gap-2">
                  <span
                    className="w-5 h-5 rounded border border-slate-300 dark:border-slate-700 shrink-0"
                    style={{
                      backgroundColor:
                        !color
                          ? 'transparent'
                          : color === 'ByLayer'
                            ? '#94a3b8'
                            : color === 'ByBlock'
                              ? '#64748b'
                              : color === '7'
                                ? '#e2e8f0'
                                : aciHex(color),
                    }}
                  />
                  <select
                    value={ACI_PRESETS.some((p) => p.value === color) ? color : 'custom'}
                    onChange={(e) => {
                      if (e.target.value !== 'custom') setColor(e.target.value);
                    }}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {ACI_PRESETS.map((p) => (
                      <option key={p.value || 'empty'} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                    {color && !ACI_PRESETS.some((p) => p.value === color) && (
                      <option value="custom">ACI #{color}</option>
                    )}
                  </select>
                  <input
                    type="text"
                    value={color === 'ByLayer' || color === 'ByBlock' ? '' : color}
                    onChange={(e) => setColor(e.target.value.trim())}
                    placeholder="ACI"
                    className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-2 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Linetype */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <TypeIcon size={13} className="text-emerald-500" />
                  Type de ligne (du dessin)
                </label>
                <div className="flex gap-2">
                  <select
                    value={linetypes.includes(linetype) ? linetype : ''}
                    onChange={(e) => setLinetype(e.target.value)}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">Ne pas modifier</option>
                    {linetypes.map((lt) => (
                      <option key={lt} value={lt}>
                        {lt}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={linetype}
                    onChange={(e) => setLinetype(e.target.value)}
                    placeholder="Ou saisir..."
                    className="w-32 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Lineweight + LinetypeScale */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <PenTool size={13} className="text-emerald-500" />
                    Épaisseur de ligne
                  </label>
                  <select
                    value={lineweight}
                    onChange={(e) => setLineweight(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {VALID_AUTOCAD_LINEWEIGHTS.map((lw) => (
                      <option key={lw.value || 'keep'} value={lw.value}>
                        {lw.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Échelle type de ligne
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.001"
                    value={linetypeScale}
                    onChange={(e) => setLinetypeScale(e.target.value)}
                    placeholder="Inchangé (ex: 1.0)"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleBatchProcess}
                disabled={isProcessing || selectedHandles.length === 0}
                className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Application dans AutoCAD...
                  </>
                ) : (
                  <>
                    <Play size={15} />
                    Appliquer à {selectedHandles.length} objet(s)
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Results */}
          {result && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  {result.errorCount === 0 ? (
                    <CheckCircle2 size={16} className="text-emerald-500" />
                  ) : (
                    <AlertTriangle size={16} className="text-amber-500" />
                  )}
                  Compte-rendu du traitement
                </h4>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{result.processed} traité(s)</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.errorCount} erreur(s)</span>
                </div>
              </div>

              {result.results.length > 0 && (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {result.results.map((item) => (
                    <div
                      key={item.handle}
                      className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {item.handle}
                          </span>
                          <span className="text-slate-500">{item.entityType}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {item.modifications.length > 0
                            ? item.modifications.join(' · ')
                            : item.message || 'Déjà conforme'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          CADService.zoomEntity({
                            handle: item.handle,
                            expectedDocument: activeFile,
                            bringToFront: true,
                          }).catch(() => {})
                        }
                        className="p-1 text-slate-400 hover:text-emerald-500 shrink-0"
                        title="Zoomer"
                      >
                        <ZoomIn size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {result.errors.length > 0 && (
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {result.errors.map((err, i) => (
                    <div
                      key={`${err.handle}_${i}`}
                      className="px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400"
                    >
                      <span className="font-mono font-semibold">{err.handle}</span> : {err.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default BatchProcessor;