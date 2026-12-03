import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import { CADService } from '../../bridge';

interface LabelConfig {
  prefix: string;
  suffix: string;
  separator: string;
  startIndex: number;
  increment: number;
  padding: number;
  includeBlockName: boolean;
  baseHeight: number;
  scale: number;
  rotation: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  followBlockRotation: boolean;
}

interface LabelRow {
  labelHandle: string;
  sourceHandle: string;
  sequence: number;
  text: string;
  x: number;
  y: number;
  z: number;
}

interface BlockLabelerPanelProps {
  blockName: string;
  activeFile: string;
  onClose: () => void;
}

const DEFAULT_CONFIG: LabelConfig = {
  prefix: 'EXT_',
  suffix: '',
  separator: '_',
  startIndex: 1,
  increment: 1,
  padding: 2,
  includeBlockName: true,
  baseHeight: 2.5,
  scale: 1,
  rotation: 0,
  offsetX: 10,
  offsetY: 0,
  offsetZ: 0,
  followBlockRotation: true
};

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const BlockLabelerPanel: React.FC<BlockLabelerPanelProps> = ({
  blockName,
  activeFile,
  onClose
}) => {
  const expectedDocument = activeFile;
  const displayDocument = activeFile.split(/[\\/]/).pop() || activeFile;
  const [config, setConfig] = useState<LabelConfig>(DEFAULT_CONFIG);
  const [labels, setLabels] = useState<LabelRow[]>([]);
  const [groupExists, setGroupExists] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingConfig = useRef<LabelConfig | null>(null);
  const updateLock = useRef(false);
  const mounted = useRef(true);

  const loadLabelSet = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await CADService.getBlockLabelSet(blockName, expectedDocument);
      if (result?.success !== true) throw new Error(result?.error || 'Lecture des libellés impossible.');
      if (!mounted.current) return;
      setGroupExists(Boolean(result.exists));
      if (result.config) setConfig({ ...DEFAULT_CONFIG, ...result.config });
      setLabels(Array.isArray(result.labels) ? result.labels : []);
    } catch (loadError) {
      if (mounted.current) setError(getErrorMessage(loadError));
    } finally {
      if (mounted.current) setIsLoading(false);
    }
  }, [blockName, expectedDocument]);

  useEffect(() => {
    mounted.current = true;
    void loadLabelSet();
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [loadLabelSet]);

  const flushLiveUpdate = useCallback(async () => {
    if (updateLock.current || !pendingConfig.current) return;
    updateLock.current = true;
    setIsUpdating(true);
    try {
      while (pendingConfig.current) {
        const nextConfig = pendingConfig.current;
        pendingConfig.current = null;
        const result = await CADService.updateBlockLabelsLive(
          { blockName, ...nextConfig },
          expectedDocument
        );
        if (result?.success !== true) throw new Error(result?.error || 'Mise à jour AutoCAD refusée.');
        if (Number(result.orphaned) > 0 && mounted.current) {
          setStatus(`${result.orphaned} libellé(s) sans insertion source sont conservés pour permettre UNDO; synchronisez pour les nettoyer.`);
        }
      }
      if (mounted.current) setError(null);
    } catch (updateError) {
      pendingConfig.current = null;
      if (mounted.current) setError(getErrorMessage(updateError));
    } finally {
      updateLock.current = false;
      if (mounted.current) setIsUpdating(false);
      if (pendingConfig.current && mounted.current) {
        timer.current = setTimeout(() => void flushLiveUpdate(), 0);
      }
    }
  }, [blockName, expectedDocument]);

  const changeConfig = (patch: Partial<LabelConfig>) => {
    const nextConfig = { ...config, ...patch };
    setConfig(nextConfig);
    setStatus('');
    if (!groupExists) return;
    pendingConfig.current = nextConfig;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushLiveUpdate(), 120);
  };

  const createOrSynchronize = async () => {
    setIsSaving(true);
    setError(null);
    setStatus('');
    try {
      const result = await CADService.createBlockLabels(
        { blockName, ...config },
        expectedDocument
      );
      if (result?.success !== true) throw new Error(result?.error || 'Création des libellés refusée.');
      if (!mounted.current) return;
      setGroupExists(true);
      const skipped = Number(result.skippedXrefs ?? 0) + Number(result.skippedHiddenLayers ?? 0);
      setStatus(
        `${result.created ?? 0} ajouté(s), ${result.updated ?? 0} actualisé(s), ${result.removed ?? 0} doublon(s)/orphelin(s) supprimé(s).` +
        (skipped ? ` ${skipped} occurrence(s) ignorée(s) (XRef ou calque masqué).` : '')
      );
      await loadLabelSet();
    } catch (saveError) {
      if (mounted.current) setError(getErrorMessage(saveError));
    } finally {
      if (mounted.current) setIsSaving(false);
    }
  };

  const deleteLabelSet = async () => {
    if (!window.confirm(`Supprimer les libellés gérés pour « ${blockName} » dans ce dessin ?`)) return;
    if (timer.current) clearTimeout(timer.current);
    pendingConfig.current = null;
    setIsSaving(true);
    setError(null);
    setStatus('');
    try {
      const result = await CADService.deleteBlockLabelSet(blockName, expectedDocument);
      if (result?.success !== true) throw new Error(result?.error || 'Suppression refusée.');
      if (!mounted.current) return;
      setLabels([]);
      setGroupExists(false);
      setStatus(`${result.removed ?? 0} libellé(s) supprimé(s).`);
    } catch (deleteError) {
      if (mounted.current) setError(getErrorMessage(deleteError));
    } finally {
      if (mounted.current) setIsSaving(false);
    }
  };

  const exportLabels = async () => {
    setError(null);
    try {
      const XLSX = await import('xlsx');
      if (!mounted.current) return;
      const rows = labels.map((label) => ({
        'Type de bloc': blockName,
        'Libellé': label.text,
        'Numéro': label.sequence,
        'Handle du bloc source': label.sourceHandle,
        'Handle du libellé': label.labelHandle,
        X: label.x,
        Y: label.y,
        Z: label.z
      }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Libellés');
      const safeName = blockName.replace(/[<>:"/\\|?*]/g, '_');
      XLSX.writeFile(workbook, `Libelles_${safeName}.xlsx`);
    } catch (exportError) {
      if (mounted.current) setError(getErrorMessage(exportError));
    }
  };

  const previewNumber = String(Math.max(0, config.startIndex)).padStart(config.padding, '0');
  const preview = `${config.prefix}${previewNumber}${config.includeBlockName ? `${config.separator}${blockName}` : ''}${config.suffix}`;

  return (
    <div className="fixed inset-0 z-[120] flex justify-end bg-slate-950/45 backdrop-blur-sm">
      <button
        type="button"
        aria-label="Fermer le panneau de libellés"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <section className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Tag size={20} />
            </span>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Libellés automatiques</h2>
              <p className="mt-1 text-xs font-semibold text-slate-500">{blockName} · {displayDocument || 'Dessin actif'}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800">
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}
          {status && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {status}
            </div>
          )}

          <section className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Préfixe
              <input value={config.prefix} onChange={(event) => changeConfig({ prefix: event.target.value })} maxLength={80} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium normal-case text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Suffixe
              <input value={config.suffix} onChange={(event) => changeConfig({ suffix: event.target.value })} maxLength={80} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium normal-case text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Début / index
              <input type="number" min={0} value={config.startIndex} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ startIndex: event.target.valueAsNumber })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Incrément
              <input type="number" min={1} value={config.increment} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ increment: event.target.valueAsNumber })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Chiffres (padding)
              <input type="number" min={1} max={8} value={config.padding} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ padding: event.target.valueAsNumber })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="space-y-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Séparateur
              <input value={config.separator} onChange={(event) => changeConfig({ separator: event.target.value })} maxLength={16} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={config.includeBlockName} onChange={(event) => changeConfig({ includeBlockName: event.target.checked })} className="accent-emerald-500" />
              Inclure le nom du bloc dans le libellé
            </label>
            <div className="col-span-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
              <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">Aperçu</p>
              <p className="mt-1 break-all font-mono text-sm font-bold text-slate-900 dark:text-white">{preview}</p>
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-500">Placement et mise à jour en direct</h3>
            <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <span>Échelle du texte <strong className="font-mono">{config.scale.toFixed(2)}×</strong></span>
              <input type="range" min={0.1} max={10} step={0.1} value={config.scale} onChange={(event) => changeConfig({ scale: Number(event.target.value) })} className="w-1/2 accent-emerald-500" />
            </label>
            <label className="grid grid-cols-[1fr_6rem] items-center gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hauteur de base
              <input type="number" min={0.01} max={10000} step={0.1} value={config.baseHeight} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ baseHeight: event.target.valueAsNumber })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
            </label>
            <label className="grid grid-cols-[1fr_6rem] items-center gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Rotation du texte (°)
              <input type="number" step={1} value={config.rotation} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ rotation: event.target.valueAsNumber })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['Décalage X', 'offsetX'],
                ['Décalage Y', 'offsetY'],
                ['Décalage Z', 'offsetZ']
              ] as const).map(([label, key]) => (
                <label key={key} className="space-y-1 text-[9px] font-bold uppercase text-slate-500">
                  {label}
                  <input type="number" step={0.5} value={config[key]} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && changeConfig({ [key]: event.target.valueAsNumber })} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={config.followBlockRotation} onChange={(event) => changeConfig({ followBlockRotation: event.target.checked })} className="accent-emerald-500" />
              Suivre la rotation du bloc
            </label>
            <p className="text-[10px] leading-relaxed text-slate-500">
              Les changements sont regroupés après 120 ms et les requêtes simultanées sont coalescées. Les Handles du bloc source et du MText sont conservés dans le DWG.
            </p>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                {isLoading ? 'Chargement…' : `${labels.length} libellé(s) lié(s)`}
                {isUpdating && <span className="ml-2 text-emerald-600">Synchronisation…</span>}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" title="Actualiser depuis AutoCAD" onClick={() => void loadLabelSet()} disabled={isLoading || isUpdating} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-40 dark:hover:bg-slate-800">
                  {isLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                </button>
                <button type="button" title="Exporter vers Excel" onClick={() => void exportLabels()} disabled={!labels.length} className="rounded-md p-1.5 text-emerald-600 hover:bg-emerald-100 disabled:opacity-40 dark:hover:bg-emerald-950">
                  <Download size={14} />
                </button>
              </div>
            </div>
            <div className="max-h-48 overflow-auto">
              {labels.length > 0 ? (
                <table className="w-full text-left text-[10px]">
                  <thead className="sticky top-0 bg-white text-slate-500 dark:bg-slate-900">
                    <tr><th className="px-3 py-2">Libellé</th><th className="px-3 py-2">Handle bloc</th><th className="px-3 py-2">X / Y</th></tr>
                  </thead>
                  <tbody>
                    {labels.map((label) => (
                      <tr key={`${label.labelHandle}-${label.sourceHandle}`} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-mono font-bold text-slate-800 dark:text-slate-200">{label.text}</td>
                        <td className="px-3 py-2 font-mono text-slate-500">{label.sourceHandle}</td>
                        <td className="px-3 py-2 font-mono text-slate-500">{label.x.toFixed(2)} / {label.y.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="p-4 text-center text-xs text-slate-500">{groupExists ? 'Aucun libellé présent dans AutoCAD.' : 'Aucun groupe enregistré pour ce type de bloc.'}</p>
              )}
            </div>
          </section>
          <p className="text-[10px] leading-relaxed text-slate-500">
            Chaque insertion ou mise à jour est une transaction AutoCAD standard : utilisez UNDO/REDO dans AutoCAD pour l’annuler ou la rétablir, puis Actualiser pour relire l’état. L’export Excel inclut les Handles et coordonnées.
          </p>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="flex gap-2">
            {groupExists && (
              <button type="button" onClick={() => void deleteLabelSet()} disabled={isSaving || isLoading || isUpdating} className="flex items-center gap-2 rounded-lg border border-red-300 px-3 py-2 text-[10px] font-black uppercase text-red-600 disabled:opacity-40 dark:border-red-900 dark:text-red-400">
                <Trash2 size={14} /> Supprimer
              </button>
            )}
          </div>
          <button type="button" onClick={() => void createOrSynchronize()} disabled={isSaving || isLoading || isUpdating} className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-[10px] font-black uppercase tracking-wide text-white disabled:opacity-50 dark:text-slate-950">
            {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Tag size={14} />}
            {groupExists ? 'Insérer / synchroniser' : 'Créer les libellés'}
          </button>
        </footer>
      </section>
    </div>
  );
};

export default BlockLabelerPanel;
