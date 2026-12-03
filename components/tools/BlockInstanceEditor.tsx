import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Crosshair, FileDown, Loader2, Paintbrush, RefreshCw, Search, X } from 'lucide-react';
import { CADService } from '../../bridge';
import { useColorManager } from '../shared/ColorManagerContext';
import RgbColorPicker from '../shared/RgbColorPicker';
import { useToast } from '../ToastContext';

interface BlockInstance {
  handle: string;
  x: number;
  y: number;
  z: number;
  layer: string;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotation: number;
}

interface BlockDetails {
  success: boolean;
  name: string;
  type: string;
  isXRef: boolean;
  instanceCount: number;
  truncated: boolean;
  instances: BlockInstance[];
  properties?: Array<{ name: string; value: string | null }>;
}

type DraftKey = 'x' | 'y' | 'z' | 'rotationDegrees' | 'scaleX' | 'scaleY' | 'scaleZ';
type InstanceDraft = Pick<BlockInstance, 'handle' | 'layer'> & Record<DraftKey, string>;

interface BlockInstanceEditorProps {
  blockName: string;
  activeFile: string;
  onClose: () => void;
  onInstanceUpdated: (instance: BlockInstance) => void;
}

const toDraft = (instance: BlockInstance): InstanceDraft => {
  return {
    handle: instance.handle,
    layer: instance.layer,
    x: String(instance.x),
    y: String(instance.y),
    z: String(instance.z),
    rotationDegrees: String(instance.rotation * 180 / Math.PI),
    scaleX: String(instance.scaleX),
    scaleY: String(instance.scaleY),
    scaleZ: String(instance.scaleZ),
  };
};

const BlockInstanceEditor: React.FC<BlockInstanceEditorProps> = ({
  blockName,
  activeFile,
  onClose,
  onInstanceUpdated,
}) => {
  const { addToast } = useToast();
  const { rgb, setRgb } = useColorManager();
  const [details, setDetails] = useState<BlockDetails | null>(null);
  const [drafts, setDrafts] = useState<Record<string, InstanceDraft>>({});
  const draftsRef = useRef<Record<string, InstanceDraft>>({});
  const [dirtyHandles, setDirtyHandles] = useState<Record<string, boolean>>({});
  const [savingHandles, setSavingHandles] = useState<Record<string, boolean>>({});
  const savingRef = useRef(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [zoomingHandle, setZoomingHandle] = useState<string | null>(null);
  const [selectedHandle, setSelectedHandle] = useState<string | null>(null);
  const [selectedHandles, setSelectedHandles] = useState<string[]>([]);
  const [bulkTarget, setBulkTarget] = useState<'all' | 'selected'>('all');
  const [bulkScale, setBulkScale] = useState('');
  const [bulkRotation, setBulkRotation] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [coloringHandle, setColoringHandle] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError('');
    CADService.getBlockDetails(blockName, 5000, activeFile)
      .then((result: BlockDetails) => {
        if (!alive) return;
        if (!result?.success || !Array.isArray(result.instances)) {
          throw new Error('Réponse AutoCAD invalide lors du chargement des occurrences.');
        }
        const nextDrafts = Object.fromEntries(
          result.instances.map((instance) => [instance.handle, toDraft(instance)])
        );
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);
        setDetails(result);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const message = error instanceof Error ? error.message : String(error);
        setLoadError(message);
        addToast(`Lecture des occurrences impossible : ${message}`, 'error');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [activeFile, addToast, blockName]);

  const updateDraft = (handle: string, update: (draft: InstanceDraft) => InstanceDraft) => {
    const current = draftsRef.current[handle];
    if (!current) return;
    const next = { ...draftsRef.current, [handle]: update(current) };
    draftsRef.current = next;
    setDrafts(next);
    setDirtyHandles((previous) => ({ ...previous, [handle]: true }));
    setErrors((previous) => ({ ...previous, [handle]: '' }));
  };

  const saveInstance = async (handle: string) => {
    const draft = draftsRef.current[handle];
    if (!draft || !dirtyHandles[handle] || savingRef.current.has(handle) || details?.isXRef) return;

    const readNumber = (key: DraftKey, label: string) => {
      const rawValue = draft[key];
      const value = Number(rawValue);
      if (rawValue.trim() === '' || !Number.isFinite(value)) {
        throw new Error(`${label} doit être un nombre valide.`);
      }
      return value;
    };

    let values: { x: number; y: number; z: number; rotationDegrees: number; scaleX: number; scaleY: number; scaleZ: number };
    try {
      values = {
        x: readNumber('x', 'X'),
        y: readNumber('y', 'Y'),
        z: readNumber('z', 'Z'),
        rotationDegrees: readNumber('rotationDegrees', 'La rotation'),
        scaleX: readNumber('scaleX', 'L’échelle X'),
        scaleY: readNumber('scaleY', 'L’échelle Y'),
        scaleZ: readNumber('scaleZ', 'L’échelle Z'),
      };
      if ([values.scaleX, values.scaleY, values.scaleZ].some((value) => Math.abs(value) < 1e-12)) {
        throw new Error('Les facteurs d’échelle doivent être différents de zéro.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setErrors((previous) => ({ ...previous, [handle]: message }));
      return;
    }

    savingRef.current.add(handle);
    setSavingHandles((previous) => ({ ...previous, [handle]: true }));
    try {
      const result = await CADService.updateBlockInstance({
        name: blockName,
        handle,
        expectedDocument: activeFile,
        layer: draft.layer,
        ...values,
      });
      if (!result?.success || !result.instance) {
        throw new Error(result?.error || 'AutoCAD n’a pas confirmé la mise à jour.');
      }

      const updated = result.instance as BlockInstance;
      const nextDrafts = { ...draftsRef.current, [handle]: toDraft(updated) };
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);
      setDetails((previous) => previous
        ? { ...previous, instances: previous.instances.map((instance) => instance.handle === handle ? updated : instance) }
        : previous);
      setDirtyHandles((previous) => ({ ...previous, [handle]: false }));
      setErrors((previous) => ({ ...previous, [handle]: '' }));
      onInstanceUpdated(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setErrors((previous) => ({ ...previous, [handle]: message }));
      addToast(`Mise à jour de l’occurrence impossible : ${message}`, 'error');
    } finally {
      savingRef.current.delete(handle);
      setSavingHandles((previous) => ({ ...previous, [handle]: false }));
    }
  };

  const saveInstanceRef = useRef(saveInstance);
  useEffect(() => {
    saveInstanceRef.current = saveInstance;
  });

  useEffect(() => {
    const dirty = Object.keys(dirtyHandles).filter((handle) => dirtyHandles[handle]);
    if (dirty.length === 0 || details?.isXRef) return;
    const timer = window.setTimeout(() => {
      dirty.forEach((handle) => { void saveInstanceRef.current(handle); });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [details?.isXRef, drafts, dirtyHandles]);

  const zoomToInstance = async (instance: BlockInstance) => {
    setSelectedHandle(instance.handle);
    setZoomingHandle(instance.handle);
    try {
      const result = await CADService.zoomBlockInstance(blockName, instance.handle, activeFile);
      if (!result?.success) throw new Error(result?.error || 'AutoCAD n’a pas confirmé le zoom.');
    } catch (error) {
      addToast(`Zoom sur l’occurrence impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setZoomingHandle(null);
    }
  };

  const updateNumericField = (handle: string, key: DraftKey, value: string) => {
    updateDraft(handle, (draft) => ({ ...draft, [key]: value }));
  };

  const selectedInstanceHandles = selectedHandles.filter((handle) =>
    details?.instances.some((instance) => instance.handle === handle)
  );

  const applyBulkTransform = async () => {
    if (!details || details.isXRef) return;
    if (Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0) {
      addToast('Attendez la fin des modifications en cours avant une mise à jour groupée.', 'info');
      return;
    }
    const handles = bulkTarget === 'all'
      ? details.instances.map((instance) => instance.handle)
      : selectedInstanceHandles;
    if (handles.length === 0) {
      addToast('Cochez les occurrences à modifier ou choisissez toute la liste.', 'error');
      return;
    }

    const update: {
      name: string;
      expectedDocument: string;
      handles: string[];
      rotationDegrees?: number;
      scaleX?: number;
      scaleY?: number;
      scaleZ?: number;
    } = { name: blockName, expectedDocument: activeFile, handles };
    if (bulkRotation.trim() !== '') {
      update.rotationDegrees = Number(bulkRotation);
      if (!Number.isFinite(update.rotationDegrees)) {
        addToast('La rotation groupée doit être un nombre valide.', 'error');
        return;
      }
    }
    if (bulkScale.trim() !== '') {
      const scale = Number(bulkScale);
      if (!Number.isFinite(scale) || Math.abs(scale) < 1e-12) {
        addToast('L’échelle uniforme doit être un nombre valide différent de zéro.', 'error');
        return;
      }
      update.scaleX = scale;
      update.scaleY = scale;
      update.scaleZ = scale;
    }
    if (update.rotationDegrees === undefined && update.scaleX === undefined) {
      addToast('Saisissez une rotation et/ou une échelle uniforme à appliquer.', 'error');
      return;
    }

    setBulkSaving(true);
    try {
      const result = await CADService.updateBlockInstances(update);
      if (!result?.success || !Array.isArray(result.instances)) {
        throw new Error(result?.error || 'AutoCAD n’a pas confirmé la mise à jour groupée.');
      }
      const updatedByHandle = new Map<string, BlockInstance>(
        result.instances.map((instance: BlockInstance) => [instance.handle, instance])
      );
      setDetails((current) => current
        ? { ...current, instances: current.instances.map((instance) => updatedByHandle.get(instance.handle) || instance) }
        : current);
      const nextDrafts = { ...draftsRef.current };
      for (const instance of result.instances as BlockInstance[]) {
        nextDrafts[instance.handle] = toDraft(instance);
        onInstanceUpdated(instance);
      }
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);
      setDirtyHandles((previous) => {
        const next = { ...previous };
        handles.forEach((handle) => { next[handle] = false; });
        return next;
      });
      addToast(`Échelle/rotation appliquée à ${result.updated} occurrence(s).`, 'success');
    } catch (error) {
      addToast(`Mise à jour groupée impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setBulkSaving(false);
    }
  };

  const colorSelectedInstance = async () => {
    if (selectedInstanceHandles.length !== 1 || details?.isXRef) {
      addToast('Cochez exactement une occurrence à identifier par couleur.', 'error');
      return;
    }
    const handle = selectedInstanceHandles[0];
    setColoringHandle(handle);
    try {
      const result = await CADService.colorBlockInstance(
        blockName,
        handle,
        activeFile,
        {
          red: Number.parseInt(rgb.slice(1, 3), 16),
          green: Number.parseInt(rgb.slice(3, 5), 16),
          blue: Number.parseInt(rgb.slice(5, 7), 16),
        }
      );
      if (!result?.success) throw new Error(result?.error || 'AutoCAD n’a pas confirmé la coloration.');
      addToast(`Occurrence ${handle} colorée.`, 'success');
    } catch (error) {
      addToast(`Coloration impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setColoringHandle(null);
    }
  };

  const exportInstances = async () => {
    if (!details || details.instances.length === 0) {
      addToast('Aucune occurrence à exporter.', 'error');
      return;
    }
    if (Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0) {
      addToast('Attendez la synchronisation des modifications avant l’export Excel.', 'info');
      return;
    }
    const safeName = blockName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'bloc';
    try {
      const choice = await CADService.chooseSavePath(
        `${safeName}_occurrences.xlsx`,
        'Exporter les coordonnées des occurrences'
      );
      if (choice?.cancelled || !choice?.path) {
        addToast('Export annulé : aucun fichier enregistré.', 'info');
        return;
      }
      const result = await CADService.exportBlockInstancesXlsx(
        blockName,
        details.instances.map((instance) => ({
          handle: instance.handle,
          layer: instance.layer,
          x: instance.x,
          y: instance.y,
          z: instance.z,
          scaleX: instance.scaleX,
          scaleY: instance.scaleY,
          scaleZ: instance.scaleZ,
          rotation: instance.rotation,
        })),
        choice.path,
        activeFile
      );
      if (!result?.success) throw new Error(result?.error || 'Le bridge n’a pas confirmé l’export.');
      addToast(`${result.rows} occurrence(s) exportée(s) vers ${result.path}.`, 'success');
    } catch (error) {
      addToast(`Export Excel impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const visibleInstances = (details?.instances || []).filter((instance) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    const draft = drafts[instance.handle];
    return [
      instance.handle,
      instance.layer,
    ].some((value) => value.toLowerCase().includes(query));
  });

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          const hasPendingChanges = Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0;
          if (hasPendingChanges) {
            if (event.target instanceof HTMLElement) event.target.blur();
            addToast('Une synchronisation est en cours. Fermez la fenêtre après son achèvement.', 'info');
            return;
          }
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-instance-editor-title"
        className="flex max-h-[92vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-xl bg-cyan-500/10 p-2.5 text-cyan-600 dark:text-cyan-400"><Crosshair size={19} /></div>
            <div className="min-w-0">
              <h2 id="block-instance-editor-title" className="truncate text-base font-black text-slate-900 dark:text-white">
                Occurrences · {blockName}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {details ? `${details.instanceCount} occurrence(s) · ${details.type} · ${activeFile}` : activeFile}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void exportInstances(); }}
              disabled={!details || details.instances.length === 0 || loading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-300"
              title="Exporter les propriétés des occurrences vers Excel"
            >
              <FileDown size={15} />
              <span className="hidden md:inline">Excel</span>
            </button>
            <label className="relative hidden sm:block">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filtrer calque, handle…"
                className="w-64 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setDetails(null);
                setLoading(true);
                CADService.getBlockDetails(blockName, 5000, activeFile)
                  .then((result: BlockDetails) => {
                    if (!result?.success || !Array.isArray(result.instances)) throw new Error('Réponse AutoCAD invalide.');
                    const nextDrafts = Object.fromEntries(result.instances.map((instance) => [instance.handle, toDraft(instance)]));
                    draftsRef.current = nextDrafts;
                    setDrafts(nextDrafts);
                    setDetails(result);
                    setLoadError('');
                  })
                  .catch((error: unknown) => {
                    const message = error instanceof Error ? error.message : String(error);
                    setLoadError(message);
                    addToast(`Actualisation impossible : ${message}`, 'error');
                  })
                  .finally(() => setLoading(false));
              }}
              disabled={loading}
              className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-cyan-500 hover:text-cyan-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
              title="Actualiser les occurrences"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’éditeur d’occurrences"
              className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-rose-400 hover:text-rose-500 dark:border-slate-700 dark:text-slate-300"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {details?.isXRef && (
          <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            Cette définition est une référence externe : les occurrences peuvent être inspectées et zoomées, mais pas modifiées.
          </div>
        )}
        {details?.truncated && (
          <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
            La liste est limitée aux 5 000 premières occurrences. Affinez le type de bloc ou actualisez après vos modifications.
          </div>
        )}
        {details?.properties && details.properties.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-2.5 text-[11px] dark:border-slate-800">
            <span className="font-bold text-slate-500">Propriétés dynamiques (aperçu) :</span>
            {details.properties.map((property) => (
              <span key={property.name} className="rounded-lg bg-slate-100 px-2 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {property.name}: {property.value ?? '—'}
              </span>
            ))}
          </div>
        )}

        {details && !loading && (
          <section className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60 sm:px-7">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Actions sur les occurrences
              </span>
              <label className="text-[10px] font-semibold text-slate-500">
                Cible
                <select
                  value={bulkTarget}
                  onChange={(event) => setBulkTarget(event.target.value as 'all' | 'selected')}
                  className="ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="all">Toute la liste ({details.instances.length})</option>
                  <option value="selected">Cochées ({selectedInstanceHandles.length})</option>
                </select>
              </label>
              <label className="text-[10px] font-semibold text-slate-500">
                Échelle uniforme
                <input
                  type="number"
                  step="any"
                  value={bulkScale}
                  onChange={(event) => setBulkScale(event.target.value)}
                  placeholder="inchangée"
                  className="ml-2 w-24 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-[10px] font-semibold text-slate-500">
                Rotation °
                <input
                  type="number"
                  step="any"
                  value={bulkRotation}
                  onChange={(event) => setBulkRotation(event.target.value)}
                  placeholder="inchangée"
                  className="ml-2 w-24 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <button
                type="button"
                onClick={() => { void applyBulkTransform(); }}
                disabled={
                  details.isXRef
                  || bulkSaving
                  || (!bulkScale.trim() && !bulkRotation.trim())
                  || (bulkTarget === 'selected' && selectedInstanceHandles.length === 0)
                }
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3 py-2 text-[10px] font-bold text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {bulkSaving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                Appliquer
              </button>
              <span className="text-[9px] text-slate-400">Les occurrences sont modifiées sans éditer leurs attributs.</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <span className="text-[10px] font-semibold text-slate-500">
                Couleur d’identification · cochez exactement une occurrence
              </span>
              <button
                type="button"
                onClick={() => setShowColorPicker((visible) => !visible)}
                disabled={details.isXRef}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 transition hover:border-rose-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="h-4 w-4 rounded border border-slate-300" style={{ backgroundColor: rgb }} />
                {showColorPicker ? 'Masquer le sélecteur' : 'Choisir la couleur'}
              </button>
              <button
                type="button"
                onClick={() => { void colorSelectedInstance(); }}
                disabled={details.isXRef || selectedInstanceHandles.length !== 1 || coloringHandle !== null}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 transition hover:border-rose-400 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {coloringHandle ? <Loader2 size={13} className="animate-spin" /> : <Paintbrush size={13} />}
                Colorer l’occurrence cochée
              </button>
              <span className="text-[9px] text-slate-400">
                Modifie la couleur de l’insertion; les entités à couleur explicite ou ByLayer gardent leur apparence.
              </span>
            </div>
            {showColorPicker && (
              <RgbColorPicker
                color={rgb}
                onChange={setRgb}
                onError={(message) => addToast(message, 'error')}
              />
            )}
          </section>
        )}

        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin text-cyan-500" /> Lecture des occurrences AutoCAD…
            </div>
          ) : loadError ? (
            <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/5 dark:text-rose-300">
              {loadError}
            </div>
          ) : visibleInstances.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-slate-500">
              <Crosshair size={24} className="text-slate-400" />
              {details?.instances.length ? 'Aucune occurrence ne correspond au filtre.' : 'Aucune occurrence trouvée pour ce type de bloc.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1190px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label="Sélectionner toutes les occurrences filtrées"
                        checked={visibleInstances.length > 0 && visibleInstances.every((instance) => selectedInstanceHandles.includes(instance.handle))}
                        onChange={(event) => {
                          const visibleHandles = visibleInstances.map((instance) => instance.handle);
                          setSelectedHandles((previous) => event.target.checked
                            ? Array.from(new Set([...previous, ...visibleHandles]))
                            : previous.filter((handle) => !visibleHandles.includes(handle)));
                        }}
                      />
                    </th>
                    <th className="px-3 py-3">Occurrence · calque</th>
                    <th className="px-2 py-3">X</th>
                    <th className="px-2 py-3">Y</th>
                    <th className="px-2 py-3">Z</th>
                    <th className="px-2 py-3">Rotation °</th>
                    <th className="px-2 py-3">Échelle X</th>
                    <th className="px-2 py-3">Échelle Y</th>
                    <th className="px-2 py-3">Échelle Z</th>
                    <th className="px-3 py-3 text-right">Zoom / état</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleInstances.map((instance) => {
                    const draft = drafts[instance.handle] || toDraft(instance);
                    const isSaving = !!savingHandles[instance.handle];
                    const isDirty = !!dirtyHandles[instance.handle];
                    return (
                      <React.Fragment key={instance.handle}>
                        <tr
                          onClick={() => { void zoomToInstance(instance); }}
                          className={`cursor-pointer transition-colors hover:bg-cyan-500/[0.05] ${
                            selectedHandle === instance.handle ? 'bg-cyan-500/[0.08]' : ''
                          }`}
                          title="Cliquer pour sélectionner et zoomer sur cette occurrence dans AutoCAD"
                        >
                          <td className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Sélectionner l’occurrence ${instance.handle}`}
                              checked={selectedInstanceHandles.includes(instance.handle)}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => setSelectedHandles((previous) => event.target.checked
                                ? [...new Set([...previous, instance.handle])]
                                : previous.filter((handle) => handle !== instance.handle))}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={draft.layer}
                              disabled={details?.isXRef || isSaving}
                              aria-label={`Calque de l’occurrence ${instance.handle}`}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => updateDraft(instance.handle, (current) => ({ ...current, layer: event.target.value }))}
                              onBlur={() => { void saveInstance(instance.handle); }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                              }}
                              className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-bold text-slate-800 outline-none focus:border-cyan-500 disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                              title="Calque de l’occurrence"
                            />
                            <span className="mt-0.5 block font-mono text-[9px] text-slate-400">Handle {instance.handle}</span>
                          </td>
                          {(['x', 'y', 'z', 'rotationDegrees', 'scaleX', 'scaleY', 'scaleZ'] as const).map((field) => (
                            <td key={field} className="px-1.5 py-2">
                              <input
                                type="number"
                                step="any"
                                value={draft[field]}
                                disabled={details?.isXRef || isSaving}
                                aria-label={`${field} de l’occurrence ${instance.handle}`}
                                onClick={(event) => event.stopPropagation()}
                                onChange={(event) => updateNumericField(instance.handle, field, event.target.value)}
                                onBlur={() => { void saveInstance(instance.handle); }}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') event.currentTarget.blur();
                                }}
                                className="w-[86px] rounded-lg border border-slate-200 bg-white px-2 py-2 font-mono text-[11px] text-slate-800 outline-none transition focus:border-cyan-500 disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                              />
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right">
                            <span className="inline-flex min-w-20 items-center justify-end gap-1.5 text-[10px] font-semibold">
                              {isSaving ? (
                                <><Loader2 size={12} className="animate-spin text-cyan-500" /><span className="text-cyan-600">Enregistrement</span></>
                              ) : isDirty ? (
                                <span className="text-amber-600 dark:text-amber-400">À synchroniser</span>
                              ) : (
                                <><Check size={12} className="text-emerald-500" /><span className="text-slate-500">À jour</span></>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void zoomToInstance(instance);
                              }}
                              className="ml-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[9px] font-bold text-slate-600 hover:border-cyan-500 hover:text-cyan-600 dark:border-slate-700 dark:text-slate-300"
                            >
                              {zoomingHandle === instance.handle
                                ? <Loader2 size={11} className="animate-spin" />
                                : <Crosshair size={11} />}
                              Zoom
                            </button>
                            {errors[instance.handle] && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[9px] font-semibold text-rose-600 dark:text-rose-400">
                                <AlertTriangle size={11} /> {errors[instance.handle]}
                              </span>
                            )}
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>Position = point d’insertion. Les modifications sont synchronisées automatiquement; rotation en degrés.</span>
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
            Fermer
          </button>
        </footer>
      </section>
    </div>
  );
};

export default BlockInstanceEditor;
