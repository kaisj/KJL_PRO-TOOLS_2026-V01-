import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Crosshair, FileDown, ListOrdered, Loader2, Paintbrush, RefreshCw, Search, X } from 'lucide-react';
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
  attributes?: BlockAttribute[];
}

interface BlockAttribute {
  tag: string;
  text: string;
}

interface AttributeUpdateResult {
  updated: number;
  updates: Array<{ handle: string; tag: string; text: string }>;
  skipped: Array<{ handle: string; reason: string }>;
}

interface AttributeRepairResult {
  updated: number;
  updates: Array<{ handle: string; tag: string }>;
  skipped: Array<{ handle: string; reason: string }>;
}

interface BlockDetails {
  success: boolean;
  name: string;
  type: string;
  isXRef: boolean;
  instanceCount: number;
  truncated: boolean;
  instances: BlockInstance[];
  attributes?: BlockAttribute[];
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
  const [activePanel, setActivePanel] = useState<'occurrences' | 'attributes'>('occurrences');
  const [attributeTag, setAttributeTag] = useState('');
  const [attributeFormat, setAttributeFormat] = useState<'numeric' | 'alphabetic' | 'alphanumeric'>('numeric');
  const [attributeStart, setAttributeStart] = useState('1');
  const [attributeStep, setAttributeStep] = useState('1');
  const [attributePrefix, setAttributePrefix] = useState('');
  const [attributeSuffix, setAttributeSuffix] = useState('');
  const [attributeBusy, setAttributeBusy] = useState(false);
  const [attributeRepairBusy, setAttributeRepairBusy] = useState(false);
  const [attributeResult, setAttributeResult] = useState<AttributeUpdateResult | null>(null);
  const [attributeRepairResult, setAttributeRepairResult] = useState<AttributeRepairResult | null>(null);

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

  const refreshBlockDetails = async (notify = true) => {
    setLoading(true);
    setLoadError('');
    try {
      const result: BlockDetails = await CADService.getBlockDetails(blockName, 5000, activeFile);
      if (!result?.success || !Array.isArray(result.instances)) {
        throw new Error('Réponse AutoCAD invalide lors du chargement des occurrences.');
      }
      const hasPendingEdits = Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0;
      if (!hasPendingEdits) {
        const nextDrafts = Object.fromEntries(result.instances.map((instance) => [instance.handle, toDraft(instance)]));
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);
      }
      setDetails(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLoadError(message);
      if (notify) addToast(`Actualisation impossible : ${message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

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
  const availableAttributeTags = Array.from(new Set(
    [
      ...(details?.attributes || []).map((attribute) => attribute.tag.trim()).filter(Boolean),
      ...(details?.instances || []).flatMap((instance) =>
        (instance.attributes || []).map((attribute) => attribute.tag.trim()).filter(Boolean)
      ),
    ]
  ));
  const availableAttributeTagsKey = availableAttributeTags.join('\u0000');

  useEffect(() => {
    if (!availableAttributeTags.includes(attributeTag)) {
      setAttributeTag(availableAttributeTags[0] || '');
    }
  }, [attributeTag, availableAttributeTagsKey]);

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

  const renumberSelectedAttributes = async () => {
    if (!details || details.isXRef || selectedInstanceHandles.length === 0 || !attributeTag) return;
    if (Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0) {
      addToast('Attendez la fin des modifications géométriques avant de numéroter les attributs.', 'info');
      return;
    }
    const matchingCount = selectedInstanceHandles.filter((handle) =>
      (details.instances.find((instance) => instance.handle === handle)?.attributes ?? details.attributes)
        ?.some((attribute) => attribute.tag.toLowerCase() === attributeTag.toLowerCase())
    ).length;
    if (matchingCount === 0) {
      addToast(`Aucune occurrence cochée ne contient le tag « ${attributeTag} ».`, 'error');
      return;
    }

    setAttributeBusy(true);
    setAttributeResult(null);
    try {
      const result = await CADService.renumberBlockAttributes({
        name: blockName,
        expectedDocument: activeFile,
        handles: selectedInstanceHandles,
        attributeTag,
        format: attributeFormat,
        start: attributeStart,
        step: attributeStep,
        prefix: attributePrefix,
        suffix: attributeSuffix,
      });
      if (!result?.success || !Array.isArray(result.updates) || !Array.isArray(result.skipped)) {
        throw new Error(result?.error || 'AutoCAD n’a pas confirmé la numérotation des attributs.');
      }

      const updates = result.updates as AttributeUpdateResult['updates'];
      const skipped = result.skipped as AttributeUpdateResult['skipped'];
      const updatedByHandle = new Map(updates.map((update) => [update.handle, update]));
      setDetails((current) => current
        ? {
          ...current,
          instances: current.instances.map((instance) => {
            const update = updatedByHandle.get(instance.handle);
            return update
              ? {
                ...instance,
                attributes: (instance.attributes || []).map((attribute) =>
                  attribute.tag.toLowerCase() === update.tag.toLowerCase()
                    ? { ...attribute, text: update.text }
                    : attribute
                ),
              }
              : instance;
          }),
        }
        : current);
      setAttributeResult({ updated: result.updated, updates, skipped });
      addToast(`${result.updated} attribut(s) numéroté(s).`, 'success');
      if (skipped.length > 0) {
        addToast(`${skipped.length} occurrence(s) ignorée(s) : tag absent.`, 'info');
      }
    } catch (error) {
      addToast(`Numérotation impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setAttributeBusy(false);
    }
  };

  const realignSelectedAttributes = async () => {
    if (!details || details.isXRef || selectedInstanceHandles.length === 0 || !attributeTag) return;
    if (Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0) {
      addToast('Attendez la fin des modifications géométriques avant de réaligner les attributs.', 'info');
      return;
    }
    const confirmed = window.confirm(
      `Réaligner le tag « ${attributeTag} » pour ${selectedInstanceHandles.length} occurrence(s) ? `
      + 'La position, la rotation et la présentation seront reprises de la définition du bloc. '
      + 'Le texte, la couleur et le calque seront conservés; les déplacements manuels de cet attribut seront remplacés.'
    );
    if (!confirmed) return;

    setAttributeRepairBusy(true);
    setAttributeRepairResult(null);
    try {
      const result = await CADService.realignBlockAttributes({
        name: blockName,
        expectedDocument: activeFile,
        handles: selectedInstanceHandles,
        attributeTag,
      });
      if (!result?.success
        || !Number.isInteger(result.updated)
        || !Array.isArray(result.updates)
        || !Array.isArray(result.skipped)) {
        throw new Error(result?.error || 'AutoCAD n’a pas confirmé le réalignement.');
      }

      setAttributeRepairResult({
        updated: result.updated,
        updates: result.updates as AttributeRepairResult['updates'],
        skipped: result.skipped as AttributeRepairResult['skipped'],
      });
      addToast(`${result.updated} attribut(s) réaligné(s).`, 'success');
      if (result.skipped.length > 0) {
        addToast(`${result.skipped.length} occurrence(s) ignorée(s); voir le rapport ci-dessous.`, 'info');
      }
      await refreshBlockDetails(false);
    } catch (error) {
      addToast(`Réalignement impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setAttributeRepairBusy(false);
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
              onClick={() => { void refreshBlockDetails(); }}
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

        <nav className="flex gap-1 border-b border-slate-200 px-5 pt-2 dark:border-slate-800" role="tablist" aria-label="Outils des occurrences">
          <button
            type="button"
            role="tab"
            aria-selected={activePanel === 'occurrences'}
            onClick={() => setActivePanel('occurrences')}
            className={`rounded-t-lg border-b-2 px-4 py-2 text-xs font-bold transition ${
              activePanel === 'occurrences'
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Occurrences
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePanel === 'attributes'}
            onClick={() => {
              setActivePanel('attributes');
              void refreshBlockDetails(false);
            }}
            className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2 text-xs font-bold transition ${
              activePanel === 'attributes'
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ListOrdered size={14} />
            Attributs
          </button>
        </nav>

        {details && !loading && activePanel === 'occurrences' && (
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

        {activePanel === 'occurrences' ? (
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
                          setAttributeResult(null);
                          setAttributeRepairResult(null);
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
                              onChange={(event) => {
                                setSelectedHandles((previous) => event.target.checked
                                  ? [...new Set([...previous, instance.handle])]
                                  : previous.filter((handle) => handle !== instance.handle));
                                setAttributeResult(null);
                                setAttributeRepairResult(null);
                              }}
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
        ) : (
          <section className="min-h-0 flex-1 overflow-auto p-5 sm:p-7">
            <div className="mx-auto max-w-3xl space-y-5">
              {loading && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 size={14} className="animate-spin text-cyan-500" /> Lecture des attributs AutoCAD…
                </div>
              )}
              {loadError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/5 dark:text-rose-300">
                  Lecture des attributs impossible : {loadError}
                </div>
              )}
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">Numérotation des attributs</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Coche les occurrences dans l’onglet Occurrences, puis choisis le tag et la séquence.
                  L’application est directe et crée une seule opération annulable dans AutoCAD.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Tag d’attribut
                  <select
                    value={attributeTag}
                    onChange={(event) => {
                      setAttributeTag(event.target.value);
                      setAttributeResult(null);
                      setAttributeRepairResult(null);
                    }}
                    disabled={availableAttributeTags.length === 0 || attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {availableAttributeTags.length === 0
                      ? <option value="">Aucun attribut disponible</option>
                      : availableAttributeTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Format
                  <select
                    value={attributeFormat}
                    onChange={(event) => {
                      const format = event.target.value as typeof attributeFormat;
                      setAttributeFormat(format);
                      setAttributeStart(format === 'numeric' ? '1' : format === 'alphabetic' ? 'A' : 'A01');
                      setAttributeResult(null);
                    }}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="numeric">Numérique</option>
                    <option value="alphabetic">Alphabétique (A, B… Z, AA…)</option>
                    <option value="alphanumeric">Alphanumérique (ex. A01, A02…)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Départ {attributeFormat === 'alphanumeric' ? '/ modèle' : ''}
                  <input
                    type={attributeFormat === 'numeric' ? 'number' : 'text'}
                    step={attributeFormat === 'numeric' ? 'any' : undefined}
                    value={attributeStart}
                    onChange={(event) => {
                      setAttributeStart(event.target.value);
                      setAttributeResult(null);
                    }}
                    placeholder={attributeFormat === 'numeric' ? '1' : attributeFormat === 'alphabetic' ? 'A' : 'A01'}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Pas {attributeFormat !== 'numeric' ? '(entier)' : ''}
                  <input
                    type="number"
                    step={attributeFormat === 'numeric' ? 'any' : '1'}
                    value={attributeStep}
                    onChange={(event) => {
                      setAttributeStep(event.target.value);
                      setAttributeResult(null);
                    }}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Préfixe (facultatif)
                  <input
                    type="text"
                    value={attributePrefix}
                    onChange={(event) => {
                      setAttributePrefix(event.target.value);
                      setAttributeResult(null);
                    }}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Suffixe (facultatif)
                  <input
                    type="text"
                    value={attributeSuffix}
                    onChange={(event) => {
                      setAttributeSuffix(event.target.value);
                      setAttributeResult(null);
                    }}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/60">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold">{selectedInstanceHandles.length}</span> occurrence(s) cochée(s), dans l’ordre de sélection.
                  <span className="ml-1 text-slate-400">Départ 1 / pas 1 par défaut.</span>
                </div>
                <button
                  type="button"
                  onClick={() => { void renumberSelectedAttributes(); }}
                  disabled={
                    details?.isXRef
                    || attributeBusy
                    || attributeRepairBusy
                    || loading
                    || selectedInstanceHandles.length === 0
                    || !attributeTag
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {attributeBusy ? <Loader2 size={14} className="animate-spin" /> : <ListOrdered size={14} />}
                  Numéroter dans AutoCAD
                </button>
                <button
                  type="button"
                  onClick={() => { void realignSelectedAttributes(); }}
                  disabled={
                    details?.isXRef
                    || attributeBusy
                    || attributeRepairBusy
                    || loading
                    || selectedInstanceHandles.length === 0
                    || !attributeTag
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-xs font-bold text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-500/30 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-500/10"
                  title="Reprendre la position, rotation et échelle depuis l’attribut de définition"
                >
                  {attributeRepairBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  Réaligner sur définition
                </button>
              </div>

              {attributeResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs dark:border-emerald-500/20 dark:bg-emerald-500/5">
                  <p className="font-bold text-emerald-800 dark:text-emerald-300">
                    {attributeResult.updated} valeur(s) appliquée(s)
                    {attributeResult.skipped.length > 0 && ` · ${attributeResult.skipped.length} occurrence(s) ignorée(s)`}
                  </p>
                  {attributeResult.updates.length > 0 && (
                    <div className="mt-2 max-h-36 overflow-auto font-mono text-[10px] text-slate-600 dark:text-slate-300">
                      {attributeResult.updates.map((update) => (
                        <div key={update.handle}>{update.handle} · {update.tag} = {update.text}</div>
                      ))}
                    </div>
                  )}
                  {attributeRepairResult && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs dark:border-amber-500/20 dark:bg-amber-500/5">
                      <p className="font-bold text-amber-900 dark:text-amber-300">
                        {attributeRepairResult.updated} attribut(s) réaligné(s)
                        {attributeRepairResult.skipped.length > 0 && ` · ${attributeRepairResult.skipped.length} occurrence(s) ignorée(s)`}
                      </p>
                      {attributeRepairResult.updates.map((update) => (
                        <div key={update.handle} className="mt-1 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          {update.handle} · {update.tag}
                        </div>
                      ))}
                      {attributeRepairResult.skipped.map((item) => (
                        <div key={item.handle} className="mt-1 text-[10px] text-amber-800 dark:text-amber-300">
                          {item.handle} · {item.reason}
                        </div>
                      ))}
                    </div>
                  )}
                  {attributeResult.skipped.length > 0 && (
                    <div className="mt-2 max-h-28 overflow-auto text-[10px] text-amber-800 dark:text-amber-300">
                      {attributeResult.skipped.map((item) => (
                        <div key={item.handle}>{item.handle} · {item.reason}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>
            {activePanel === 'occurrences'
              ? 'Position = point d’insertion. Les modifications sont synchronisées automatiquement; rotation en degrés.'
              : 'Les occurrences sans le tag sélectionné sont ignorées et signalées.'}
          </span>
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
            Fermer
          </button>
        </footer>
      </section>
    </div>
  );
};

export default BlockInstanceEditor;
