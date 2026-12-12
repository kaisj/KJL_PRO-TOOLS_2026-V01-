import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Crosshair,
  FileDown,
  FileSpreadsheet,
  ListOrdered,
  Loader2,
  Paintbrush,
  RefreshCw,
  Route,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useColorManager } from '../shared/ColorManagerContext';
import { useToast } from '../ToastContext';
import { matchesAnyWildcard } from '../../utils/wildcardMatch';
import { aciHex, formatCadColorLabel, parseCadColorToRgbTuple } from '../../utils/blockHighlightColors';
import {
  BlockAttribute,
  BlockInstance,
  computeSequenceValues,
  DynamicProperty,
  exportInstancesWorkbookBrowser,
  orderInstancesSpatially,
  ParsedExcelImport,
  parseImportedExcelBuffer,
  PolylineSortEntry,
  SpatialSortMode,
} from './blockInstanceHelpers';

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

interface BatchImportResult {
  updated: number;
  attributesUpdated: number;
  dynamicPropsUpdated: number;
  skipped: Array<{ handle: string; reason: string }>;
}

interface BlockDetails {
  success: boolean;
  name: string;
  displayName?: string;
  xrefName?: string;
  type: string;
  isXRef: boolean;
  instanceCount: number;
  truncated: boolean;
  instances: BlockInstance[];
  attributes?: BlockAttribute[];
  properties?: DynamicProperty[];
}

type DraftKey = 'x' | 'y' | 'z' | 'rotationDegrees' | 'scaleX' | 'scaleY' | 'scaleZ';
type InstanceDraft = Pick<BlockInstance, 'handle' | 'layer'> & Record<DraftKey, string>;
type ActivePanel = 'occurrences' | 'attributes' | 'dynamic' | 'excel';

interface BlockInstanceEditorProps {
  blockName: string;
  activeFile: string;
  onClose: () => void;
  onInstanceUpdated: (instance: BlockInstance) => void;
}

const toDraft = (instance: BlockInstance): InstanceDraft => ({
  handle: instance.handle,
  layer: instance.layer,
  x: String(instance.x),
  y: String(instance.y),
  z: String(instance.z),
  rotationDegrees: String((instance.rotation * 180) / Math.PI),
  scaleX: String(instance.scaleX),
  scaleY: String(instance.scaleY),
  scaleZ: String(instance.scaleZ),
});

const formatUnitsBadge = (unitsType?: string): string => {
  switch ((unitsType || '').toLowerCase()) {
    case 'angular':
      return '°';
    case 'distance':
      return 'dist';
    case 'area':
      return 'aire';
    default:
      return '';
  }
};

const BlockInstanceEditor: React.FC<BlockInstanceEditorProps> = ({
  blockName,
  activeFile,
  onClose,
  onInstanceUpdated,
}) => {
  const { addToast } = useToast();
  const { rgb, setRgb, openColorPicker } = useColorManager();
  const [instanceColor, setInstanceColor] = useState<string>(rgb);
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
  const [coloringHandle, setColoringHandle] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<ActivePanel>('occurrences');

  // Attributes & Spatial Renumbering state
  const [attributeTag, setAttributeTag] = useState('');
  const [attributeFormat, setAttributeFormat] = useState<'numeric' | 'alphabetic' | 'alphanumeric'>('numeric');
  const [attributeStart, setAttributeStart] = useState('1');
  const [attributeStep, setAttributeStep] = useState('1');
  const [attributePrefix, setAttributePrefix] = useState('');
  const [attributeSuffix, setAttributeSuffix] = useState('');
  const [sortMode, setSortMode] = useState<SpatialSortMode>('left_right_top_bottom');
  const [rowTolerance, setRowTolerance] = useState('0.5');
  const [reverseOrder, setReverseOrder] = useState(false);
  const [pickedPolyline, setPickedPolyline] = useState<{
    handle: string;
    entityType: string;
    layer: string;
    length: number;
  } | null>(null);
  const [polylineOrdered, setPolylineOrdered] = useState<PolylineSortEntry[]>([]);
  const [polylinePicking, setPolylinePicking] = useState(false);
  const [polylineSorting, setPolylineSorting] = useState(false);
  const [attributeBusy, setAttributeBusy] = useState(false);
  const [attributeRepairBusy, setAttributeRepairBusy] = useState(false);
  const [attributeResult, setAttributeResult] = useState<AttributeUpdateResult | null>(null);
  const [attributeRepairResult, setAttributeRepairResult] = useState<AttributeRepairResult | null>(null);

  // Dynamic Block Properties state
  const [dynTarget, setDynTarget] = useState<'all' | 'selected'>('all');
  const [dynBatchDraft, setDynBatchDraft] = useState<Record<string, string>>({});
  const [dynRowDrafts, setDynRowDrafts] = useState<Record<string, Record<string, string>>>({});
  const [dynRowDirty, setDynRowDirty] = useState<Record<string, boolean>>({});
  const [dynBatchBusy, setDynBatchBusy] = useState(false);
  const [dynRowSaving, setDynRowSaving] = useState<Record<string, boolean>>({});
  const [showReadonlyDyn, setShowReadonlyDyn] = useState(false);

  // Excel <-> Handle state
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedImport, setParsedImport] = useState<ParsedExcelImport | null>(null);
  const [importApplyGeometry, setImportApplyGeometry] = useState(true);
  const [importApplyAttributes, setImportApplyAttributes] = useState(true);
  const [importApplyDynamic, setImportApplyDynamic] = useState(true);
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<BatchImportResult | null>(null);

  const initDynamicRowDrafts = (instances: BlockInstance[]) => {
    const map: Record<string, Record<string, string>> = {};
    for (const inst of instances) {
      const propMap: Record<string, string> = {};
      for (const prop of inst.dynamicProperties || []) {
        propMap[prop.name] = prop.value ?? '';
      }
      map[inst.handle] = propMap;
    }
    setDynRowDrafts(map);
    setDynRowDirty({});
  };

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
        initDynamicRowDrafts(result.instances);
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
    return () => {
      alive = false;
    };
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
        const nextDrafts = Object.fromEntries(
          result.instances.map((instance) => [instance.handle, toDraft(instance)])
        );
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);
      }
      if (!Object.values(dynRowDirty).some(Boolean)) {
        initDynamicRowDrafts(result.instances);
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

  const mergeUpdatedInstances = (updatedList: BlockInstance[]) => {
    if (updatedList.length === 0) return;
    const byHandle = new Map(updatedList.map((inst) => [inst.handle, inst]));
    setDetails((prev) =>
      prev
        ? {
            ...prev,
            instances: prev.instances.map((inst) => byHandle.get(inst.handle) || inst),
          }
        : prev
    );
    const nextDrafts = { ...draftsRef.current };
    const nextDynDrafts = { ...dynRowDrafts };
    for (const inst of updatedList) {
      nextDrafts[inst.handle] = toDraft(inst);
      const propMap: Record<string, string> = {};
      for (const prop of inst.dynamicProperties || []) {
        propMap[prop.name] = prop.value ?? '';
      }
      nextDynDrafts[inst.handle] = propMap;
      onInstanceUpdated(inst);
    }
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
    setDynRowDrafts(nextDynDrafts);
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

    let values: {
      x: number;
      y: number;
      z: number;
      rotationDegrees: number;
      scaleX: number;
      scaleY: number;
      scaleZ: number;
    };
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
      mergeUpdatedInstances([updated]);
      setDirtyHandles((previous) => ({ ...previous, [handle]: false }));
      setErrors((previous) => ({ ...previous, [handle]: '' }));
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
      dirty.forEach((handle) => {
        void saveInstanceRef.current(handle);
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [details?.isXRef, drafts, dirtyHandles]);

  const zoomToInstance = async (instance: BlockInstance) => {
    const zoomKey = instance.instanceKey || instance.handle;
    setSelectedHandle(zoomKey);
    setZoomingHandle(zoomKey);
    try {
      const result = await CADService.zoomBlockInstance(
        blockName,
        instance.handle,
        activeFile,
        instance.isXref || details?.isXRef
          ? {
              isXref: instance.isXref ?? details?.isXRef,
              xrefName: instance.xrefName ?? details?.xrefName,
              xrefHandleChain: instance.xrefHandleChain,
              layoutName: instance.layoutName,
              bounds: instance.bounds,
            }
          : undefined
      );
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

  const selectedInstanceHandles = useMemo(
    () =>
      selectedHandles.filter((handle) =>
        details?.instances.some((instance) => instance.handle === handle)
      ),
    [details?.instances, selectedHandles]
  );

  const availableAttributeTags = useMemo(
    () =>
      Array.from(
        new Set([
          ...(details?.attributes || []).map((attribute) => attribute.tag.trim()).filter(Boolean),
          ...(details?.instances || []).flatMap((instance) =>
            (instance.attributes || []).map((attribute) => attribute.tag.trim()).filter(Boolean)
          ),
        ])
      ),
    [details?.attributes, details?.instances]
  );
  const availableAttributeTagsKey = availableAttributeTags.join('\u0000');

  useEffect(() => {
    if (!availableAttributeTags.includes(attributeTag)) {
      setAttributeTag(availableAttributeTags[0] || '');
    }
  }, [attributeTag, availableAttributeTags, availableAttributeTagsKey]);

  const allDynamicPropsMeta = useMemo(() => {
    const map = new Map<string, DynamicProperty>();
    const addProp = (p: DynamicProperty) => {
      if (!p.name) return;
      const prev = map.get(p.name);
      if (!prev) {
        map.set(p.name, { ...p });
      } else if ((!prev.allowedValues || prev.allowedValues.length === 0) && p.allowedValues?.length) {
        map.set(p.name, { ...prev, allowedValues: p.allowedValues });
      }
    };
    for (const p of details?.properties || []) addProp(p);
    for (const inst of details?.instances || []) {
      for (const p of inst.dynamicProperties || []) addProp(p);
    }
    return Array.from(map.values());
  }, [details?.properties, details?.instances]);

  const editableVisibleDynProps = useMemo(
    () => allDynamicPropsMeta.filter((p) => p.show !== false && !p.readOnly),
    [allDynamicPropsMeta]
  );

  const visibleDynPropsInTable = useMemo(
    () => (showReadonlyDyn ? allDynamicPropsMeta : editableVisibleDynProps),
    [allDynamicPropsMeta, editableVisibleDynProps, showReadonlyDyn]
  );

  const visibleInstances = useMemo(
    () =>
      (details?.instances || []).filter((instance) => {
        if (!search.trim()) return true;
        return matchesAnyWildcard(
          [
            instance.handle,
            instance.layer,
            instance.dynamicName || '',
            ...(instance.attributes || []).flatMap((a) => [a.tag, a.text, `${a.tag} ${a.text}`]),
            ...(instance.dynamicProperties || []).flatMap((d) => [d.name, String(d.value ?? ''), `${d.name} ${d.value ?? ''}`]),
          ],
          search
        );
      }),
    [details?.instances, search]
  );

  const sortAlongPolyline = async (polylineHandle: string, targetHandles: string[], reverse: boolean) => {
    if (!polylineHandle || targetHandles.length === 0) return;
    setPolylineSorting(true);
    try {
      const res = await CADService.sortInstancesAlongPolyline({
        name: blockName,
        expectedDocument: activeFile,
        polylineHandle,
        handles: targetHandles,
        reverseOrder: reverse,
      });
      if (!res?.success || !Array.isArray(res.ordered)) {
        throw new Error(res?.error || 'Impossible de trier selon la polyligne.');
      }
      setPolylineOrdered(res.ordered as PolylineSortEntry[]);
    } catch (error) {
      addToast(`Tri polyligne impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setPolylineSorting(false);
    }
  };

  const handlePickPolyline = async () => {
    setPolylinePicking(true);
    try {
      const res = await CADService.pickRenumberPolyline();
      if (res?.cancelled) {
        addToast('Sélection de polyligne annulée.', 'info');
        return;
      }
      if (!res?.success || !res.handle) {
        throw new Error(res?.error || 'Entité courbe invalide.');
      }
      setPickedPolyline({
        handle: res.handle,
        entityType: res.entityType || 'POLYLINE',
        layer: res.layer || '',
        length: Number(res.length) || 0,
      });
      setSortMode('polyline');
      const targetHandles =
        selectedInstanceHandles.length > 0
          ? selectedInstanceHandles
          : (details?.instances || []).map((i) => i.handle);
      if (targetHandles.length > 0) {
        await sortAlongPolyline(res.handle, targetHandles, reverseOrder);
      }
      addToast(`Polyligne ${res.handle} sélectionnée.`, 'success');
    } catch (error) {
      addToast(`Sélection impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setPolylinePicking(false);
    }
  };

  useEffect(() => {
    if (sortMode === 'polyline' && pickedPolyline?.handle && selectedInstanceHandles.length > 0) {
      void sortAlongPolyline(pickedPolyline.handle, selectedInstanceHandles, reverseOrder);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortMode, pickedPolyline?.handle, selectedInstanceHandles.join(','), reverseOrder]);

  const renumberPreview = useMemo(() => {
    if (!details || selectedInstanceHandles.length === 0 || !attributeTag) {
      return { rows: [] as Array<{ instance: BlockInstance; currentText: string; nextText: string; hasTag: boolean }>, error: '' };
    }
    const instByHandle = new Map(details.instances.map((i) => [i.handle, i]));
    const selectedInstances = selectedInstanceHandles
      .map((h) => instByHandle.get(h))
      .filter((x): x is BlockInstance => Boolean(x));

    const ordered = orderInstancesSpatially(
      selectedInstances,
      sortMode,
      Number(rowTolerance),
      polylineOrdered,
      sortMode === 'polyline' ? false : reverseOrder
    );

    const withTagCount = ordered.filter((inst) =>
      (inst.attributes || []).some((a) => a.tag.toLowerCase() === attributeTag.toLowerCase())
    ).length;

    const seq = computeSequenceValues(
      attributeFormat,
      attributeStart,
      attributeStep,
      attributePrefix,
      attributeSuffix,
      withTagCount
    );
    if (seq.error) {
      return {
        rows: ordered.map((instance) => {
          const attr = (instance.attributes || []).find(
            (a) => a.tag.toLowerCase() === attributeTag.toLowerCase()
          );
          return {
            instance,
            currentText: attr?.text ?? '',
            nextText: '—',
            hasTag: Boolean(attr),
          };
        }),
        error: seq.error,
      };
    }

    let seqIdx = 0;
    const rows = ordered.map((instance) => {
      const attr = (instance.attributes || []).find(
        (a) => a.tag.toLowerCase() === attributeTag.toLowerCase()
      );
      if (!attr) {
        return { instance, currentText: '', nextText: 'Tag absent', hasTag: false };
      }
      const nextText = seq.values[seqIdx++] ?? '';
      return { instance, currentText: attr.text ?? '', nextText, hasTag: true };
    });

    return { rows, error: '' };
  }, [
    details,
    selectedInstanceHandles,
    attributeTag,
    sortMode,
    rowTolerance,
    polylineOrdered,
    reverseOrder,
    attributeFormat,
    attributeStart,
    attributeStep,
    attributePrefix,
    attributeSuffix,
  ]);

  const applyBulkTransform = async () => {
    if (!details || details.isXRef) return;
    if (Object.values(dirtyHandles).some(Boolean) || savingRef.current.size > 0) {
      addToast('Attendez la fin des modifications en cours avant une mise à jour groupée.', 'info');
      return;
    }
    const handles =
      bulkTarget === 'all'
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
      mergeUpdatedInstances(result.instances as BlockInstance[]);
      setDirtyHandles((previous) => {
        const next = { ...previous };
        handles.forEach((handle) => {
          next[handle] = false;
        });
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
    const [red, green, blue] = parseCadColorToRgbTuple(instanceColor);
    try {
      const result = await CADService.colorBlockInstance(blockName, handle, activeFile, {
        red,
        green,
        blue,
      });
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
    if (sortMode === 'polyline' && !pickedPolyline?.handle) {
      addToast('Sélectionnez d’abord une polyligne dans AutoCAD.', 'error');
      return;
    }
    const matchingCount = selectedInstanceHandles.filter((handle) =>
      (details.instances.find((instance) => instance.handle === handle)?.attributes ?? details.attributes)?.some(
        (attribute) => attribute.tag.toLowerCase() === attributeTag.toLowerCase()
      )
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
        sortMode,
        rowTolerance: Number.isFinite(Number(rowTolerance)) ? Number(rowTolerance) : 0.5,
        polylineHandle: sortMode === 'polyline' ? pickedPolyline?.handle : undefined,
        reverseOrder,
      });
      if (!result?.success || !Array.isArray(result.updates) || !Array.isArray(result.skipped)) {
        throw new Error(result?.error || 'AutoCAD n’a pas confirmé la numérotation des attributs.');
      }

      const updates = result.updates as AttributeUpdateResult['updates'];
      const skipped = result.skipped as AttributeUpdateResult['skipped'];
      const updatedByHandle = new Map(updates.map((update) => [update.handle, update]));
      setDetails((current) =>
        current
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
          : current
      );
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
      `Réaligner le tag « ${attributeTag} » pour ${selectedInstanceHandles.length} occurrence(s) ? ` +
        'La position, la rotation et la présentation seront reprises de la définition du bloc. ' +
        'Le texte, la couleur et le calque seront conservés; les déplacements manuels de cet attribut seront remplacés.'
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
      if (
        !result?.success ||
        !Number.isInteger(result.updated) ||
        !Array.isArray(result.updates) ||
        !Array.isArray(result.skipped)
      ) {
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

  const applyBatchDynamicProperties = async () => {
    if (!details || details.isXRef) return;
    const handles =
      dynTarget === 'all'
        ? details.instances.map((i) => i.handle)
        : selectedInstanceHandles;
    if (handles.length === 0) {
      addToast('Sélectionnez au moins une occurrence cible.', 'error');
      return;
    }

    const updates = (Object.entries(dynBatchDraft) as Array<[string, string]>)
      .filter(([, val]) => val !== undefined && val.trim() !== '')
      .map(([name, value]) => ({ name, value: value.trim() }));
    if (updates.length === 0) {
      addToast('Modifiez au moins un paramètre dynamique avant d’appliquer.', 'info');
      return;
    }

    setDynBatchBusy(true);
    try {
      const res = await CADService.updateDynamicProperties({
        name: blockName,
        expectedDocument: activeFile,
        handles,
        updates,
      });
      if (!res?.success || !Array.isArray(res.instances)) {
        throw new Error(res?.error || 'Mise à jour des paramètres dynamiques refusée par AutoCAD.');
      }
      mergeUpdatedInstances(res.instances as BlockInstance[]);
      setDynRowDirty((prev) => {
        const next = { ...prev };
        handles.forEach((h) => {
          next[h] = false;
        });
        return next;
      });
      addToast(
        `${res.propertiesUpdated ?? updates.length} paramètre(s) dynamique(s) appliqué(s) sur ${res.updated} occurrence(s).`,
        'success'
      );
    } catch (error) {
      addToast(`Mise à jour dynamique impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setDynBatchBusy(false);
    }
  };

  const saveSingleDynamicRow = async (instance: BlockInstance) => {
    if (!details || details.isXRef) return;
    const rowDraft = dynRowDrafts[instance.handle];
    if (!rowDraft) return;

    const updates: Array<{ name: string; value: string }> = [];
    for (const prop of instance.dynamicProperties || []) {
      if (prop.readOnly || prop.show === false) continue;
      const nextVal = (rowDraft[prop.name] ?? '').trim();
      const prevVal = (prop.value ?? '').trim();
      if (nextVal !== '' && nextVal !== prevVal) {
        updates.push({ name: prop.name, value: nextVal });
      }
    }
    if (updates.length === 0) {
      setDynRowDirty((prev) => ({ ...prev, [instance.handle]: false }));
      return;
    }

    setDynRowSaving((prev) => ({ ...prev, [instance.handle]: true }));
    try {
      const res = await CADService.updateDynamicProperties({
        name: blockName,
        expectedDocument: activeFile,
        handles: [instance.handle],
        updates,
      });
      if (!res?.success || !Array.isArray(res.instances)) {
        throw new Error(res?.error || 'AutoCAD n’a pas confirmé la mise à jour.');
      }
      mergeUpdatedInstances(res.instances as BlockInstance[]);
      setDynRowDirty((prev) => ({ ...prev, [instance.handle]: false }));
      addToast(`Occurrence ${instance.handle} mise à jour.`, 'success');
    } catch (error) {
      addToast(`Erreur paramètre dynamique : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setDynRowSaving((prev) => ({ ...prev, [instance.handle]: false }));
    }
  };

  const exportInstancesNative = async () => {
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
        'Exporter les occurrences (Handle, Attributs, Dynamiques)'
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
          attributes: instance.attributes || [],
          dynamicProperties: instance.dynamicProperties || [],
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

  const exportInstancesBrowser = () => {
    if (!details || details.instances.length === 0) {
      addToast('Aucune occurrence à exporter.', 'error');
      return;
    }
    try {
      const fileName = exportInstancesWorkbookBrowser(
        blockName,
        activeFile,
        details.instances,
        availableAttributeTags,
        editableVisibleDynProps.map((p) => p.name)
      );
      addToast(`Classeur téléchargé : ${fileName}`, 'success');
    } catch (error) {
      addToast(`Téléchargement Excel impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const handleExcelFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !details) return;
    setImportResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseImportedExcelBuffer(
        file.name,
        buffer,
        details.instances,
        availableAttributeTags,
        editableVisibleDynProps.map((p) => p.name)
      );
      setParsedImport(parsed);
      if (parsed.diffs.length === 0) {
        addToast('Aucune différence détectée par rapport aux occurrences AutoCAD actuelles.', 'info');
      } else {
        addToast(
          `${parsed.diffs.length} modification(s) prête(s) sur ${parsed.payloadRows.length} occurrence(s).`,
          'success'
        );
      }
    } catch (error) {
      addToast(`Lecture Excel impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const filteredImportDiffs = useMemo(() => {
    if (!parsedImport) return [];
    return parsedImport.diffs.filter((d) => {
      if (d.category === 'geometry' && !importApplyGeometry) return false;
      if (d.category === 'attribute' && !importApplyAttributes) return false;
      if (d.category === 'dynamic' && !importApplyDynamic) return false;
      return true;
    });
  }, [parsedImport, importApplyGeometry, importApplyAttributes, importApplyDynamic]);

  const applyImportedExcelToAutoCAD = async () => {
    if (!details || details.isXRef || !parsedImport) return;
    const rowsToSend = parsedImport.payloadRows.filter((row) => {
      const hasGeom =
        importApplyGeometry &&
        (row.layer !== undefined ||
          row.x !== undefined ||
          row.y !== undefined ||
          row.z !== undefined ||
          row.rotationDegrees !== undefined ||
          row.scaleX !== undefined ||
          row.scaleY !== undefined ||
          row.scaleZ !== undefined);
      const hasAttr = importApplyAttributes && row.attributes && Object.keys(row.attributes).length > 0;
      const hasDyn =
        importApplyDynamic && row.dynamicProperties && Object.keys(row.dynamicProperties).length > 0;
      return Boolean(hasGeom || hasAttr || hasDyn);
    });

    if (rowsToSend.length === 0) {
      addToast('Aucune modification sélectionnée à appliquer dans AutoCAD.', 'info');
      return;
    }

    setImportBusy(true);
    setImportResult(null);
    try {
      const res = await CADService.batchImportBlockInstances({
        name: blockName,
        expectedDocument: activeFile,
        rows: rowsToSend,
        applyGeometry: importApplyGeometry,
        applyAttributes: importApplyAttributes,
        applyDynamicProperties: importApplyDynamic,
      });
      if (!res?.success) {
        throw new Error(res?.error || 'Import Excel refusé par AutoCAD.');
      }
      if (Array.isArray(res.instances)) {
        mergeUpdatedInstances(res.instances as BlockInstance[]);
      }
      setImportResult({
        updated: Number(res.updated) || 0,
        attributesUpdated: Number(res.attributesUpdated) || 0,
        dynamicPropsUpdated: Number(res.dynamicPropsUpdated) || 0,
        skipped: Array.isArray(res.skipped) ? res.skipped : [],
      });
      setParsedImport(null);
      addToast(
        `${res.updated} occurrence(s) mise(s) à jour (${res.attributesUpdated ?? 0} attr., ${res.dynamicPropsUpdated ?? 0} dyn.).`,
        'success'
      );
    } catch (error) {
      addToast(`Application Excel impossible : ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setImportBusy(false);
    }
  };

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
        className="flex max-h-[92vh] w-full max-w-[1520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-xl bg-cyan-500/10 p-2.5 text-cyan-600 dark:text-cyan-400">
              <Crosshair size={19} />
            </div>
            <div className="min-w-0">
              <h2 id="block-instance-editor-title" className="truncate text-base font-black text-slate-900 dark:text-white">
                Occurrences · {details?.displayName || blockName}
                {details?.xrefName ? ` (${details.xrefName})` : ''}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {details ? `${details.instanceCount} occurrence(s) · ${details.type} · ${activeFile}` : activeFile}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportInstancesBrowser}
              disabled={!details || details.instances.length === 0 || loading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-300"
              title="Télécharger immédiatement le classeur Excel (.xlsx) avec Handle, Attributs et Dynamiques"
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
                placeholder="Filtrer calque, handle, attribut…"
                className="w-64 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                void refreshBlockDetails();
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

        <nav className="flex flex-wrap gap-1 border-b border-slate-200 px-5 pt-2 dark:border-slate-800" role="tablist" aria-label="Outils des occurrences">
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
            onClick={() => setActivePanel('attributes')}
            className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2 text-xs font-bold transition ${
              activePanel === 'attributes'
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ListOrdered size={14} />
            Renumérotation & Attributs
            {availableAttributeTags.length > 0 && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {availableAttributeTags.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePanel === 'dynamic'}
            onClick={() => setActivePanel('dynamic')}
            className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2 text-xs font-bold transition ${
              activePanel === 'dynamic'
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal size={14} />
            Blocs Dynamiques
            {editableVisibleDynProps.length > 0 && (
              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-700 dark:text-cyan-300">
                {editableVisibleDynProps.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePanel === 'excel'}
            onClick={() => setActivePanel('excel')}
            className={`inline-flex items-center gap-2 rounded-t-lg border-b-2 px-4 py-2 text-xs font-bold transition ${
              activePanel === 'excel'
                ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileSpreadsheet size={14} />
            Excel ↔ Handle
          </button>
        </nav>

        {/* ===================== TAB 1: OCCURRENCES ===================== */}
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
                onClick={() => {
                  void applyBulkTransform();
                }}
                disabled={
                  details.isXRef ||
                  bulkSaving ||
                  (!bulkScale.trim() && !bulkRotation.trim()) ||
                  (bulkTarget === 'selected' && selectedInstanceHandles.length === 0)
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
                onClick={() =>
                  openColorPicker({
                    value: instanceColor,
                    title: 'Couleur d’identification de l’occurrence',
                    allowByLayerByBlock: false,
                    onSelect: (nextColor) => {
                      setInstanceColor(nextColor);
                      if (/^#[0-9a-f]{6}$/i.test(nextColor)) {
                        setRgb(nextColor.toLowerCase());
                      }
                    },
                  })
                }
                disabled={details.isXRef}
                title="Cliquer pour ouvrir la palette ACI / RGB"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 transition hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
              >
                <span className="h-4 w-4 rounded border border-slate-300 dark:border-slate-700" style={{ backgroundColor: aciHex(instanceColor) }} />
                <span>{formatCadColorLabel(instanceColor)}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void colorSelectedInstance();
                }}
                disabled={details.isXRef || selectedInstanceHandles.length !== 1 || coloringHandle !== null}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 transition hover:border-rose-400 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {coloringHandle ? <Loader2 size={13} className="animate-spin" /> : <Paintbrush size={13} />}
                Colorer l’occurrence cochée
              </button>
            </div>
          </section>
        )}

        {activePanel === 'occurrences' && (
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
                {details?.instances.length
                  ? 'Aucune occurrence ne correspond au filtre.'
                  : 'Aucune occurrence trouvée pour ce type de bloc.'}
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
                          checked={
                            visibleInstances.length > 0 &&
                            visibleInstances.every((instance) => selectedInstanceHandles.includes(instance.handle))
                          }
                          onChange={(event) => {
                            const visibleHandles = visibleInstances.map((instance) => instance.handle);
                            setSelectedHandles((previous) =>
                              event.target.checked
                                ? Array.from(new Set([...previous, ...visibleHandles]))
                                : previous.filter((handle) => !visibleHandles.includes(handle))
                            );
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
                      const rowKey = instance.instanceKey || instance.handle;
                      const draft = drafts[instance.handle] || toDraft(instance);
                      const isSaving = !!savingHandles[instance.handle];
                      const isDirty = !!dirtyHandles[instance.handle];
                      return (
                        <tr
                          key={rowKey}
                          onClick={() => {
                            void zoomToInstance(instance);
                          }}
                          className={`cursor-pointer transition-colors hover:bg-cyan-500/[0.05] ${
                            selectedHandle === rowKey ? 'bg-cyan-500/[0.08]' : ''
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
                                setSelectedHandles((previous) =>
                                  event.target.checked
                                    ? [...new Set([...previous, instance.handle])]
                                    : previous.filter((handle) => handle !== instance.handle)
                                );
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
                              onChange={(event) =>
                                updateDraft(instance.handle, (current) => ({ ...current, layer: event.target.value }))
                              }
                              onBlur={() => {
                                void saveInstance(instance.handle);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                              }}
                              className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-bold text-slate-800 outline-none focus:border-cyan-500 disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                              title="Calque de l’occurrence"
                            />
                            <span className="mt-0.5 block font-mono text-[9px] text-slate-400">
                              Handle {instance.handle}
                              {instance.dynamicName ? ` · ${instance.dynamicName}` : ''}
                            </span>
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
                                onBlur={() => {
                                  void saveInstance(instance.handle);
                                }}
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
                                <>
                                  <Loader2 size={12} className="animate-spin text-cyan-500" />
                                  <span className="text-cyan-600">Enregistrement</span>
                                </>
                              ) : isDirty ? (
                                <span className="text-amber-600 dark:text-amber-400">À synchroniser</span>
                              ) : (
                                <>
                                  <Check size={12} className="text-emerald-500" />
                                  <span className="text-slate-500">À jour</span>
                                </>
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
                              {zoomingHandle === (instance.instanceKey || instance.handle) ? (
                                <Loader2 size={11} className="animate-spin" />
                              ) : (
                                <Crosshair size={11} />
                              )}
                              Zoom
                            </button>
                            {errors[instance.handle] && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[9px] font-semibold text-rose-600 dark:text-rose-400">
                                <AlertTriangle size={11} /> {errors[instance.handle]}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ===================== TAB 2: SPATIAL RENUMBERING & ATTRIBUTES ===================== */}
        {activePanel === 'attributes' && (
          <section className="min-h-0 flex-1 overflow-auto p-5 sm:p-7">
            <div className="mx-auto max-w-4xl space-y-5">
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

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/60">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold text-slate-900 dark:text-white">{selectedInstanceHandles.length}</span>{' '}
                  occurrence(s) sélectionnée(s) sur {details?.instances.length ?? 0}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedHandles((details?.instances || []).map((i) => i.handle))}
                    disabled={!details || details.instances.length === 0}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-cyan-500 hover:text-cyan-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Tout cocher ({details?.instances.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedHandles(visibleInstances.map((i) => i.handle))}
                    disabled={visibleInstances.length === 0}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-cyan-500 hover:text-cyan-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Cocher filtrées ({visibleInstances.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedHandles([])}
                    disabled={selectedInstanceHandles.length === 0}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-500 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                  >
                    Décocher
                  </button>
                </div>
              </div>

              {/* Spatial Sort Card */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center gap-2">
                  <ArrowUpDown size={15} className="text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    Tri spatial intelligent
                  </h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">
                    Ordre de parcours
                    <select
                      value={sortMode}
                      onChange={(e) => {
                        setSortMode(e.target.value as SpatialSortMode);
                        setAttributeResult(null);
                      }}
                      className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="left_right_top_bottom">Gauche → Droite, puis Haut → Bas (lecture classique)</option>
                      <option value="top_bottom_left_right">Haut → Bas, puis Gauche → Droite (par colonnes)</option>
                      <option value="serpentine_lr">Serpentin Gauche ↔ Droite (aller-retour par rangée)</option>
                      <option value="serpentine_tb">Serpentin Haut ↕ Bas (aller-retour par colonne)</option>
                      <option value="polyline">Selon le tracé d’une polyligne AutoCAD</option>
                      <option value="selection">Ordre actuel de la liste</option>
                    </select>
                  </label>

                  {sortMode === 'polyline' ? (
                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          void handlePickPolyline();
                        }}
                        disabled={polylinePicking || details?.isXRef}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {polylinePicking ? <Loader2 size={14} className="animate-spin" /> : <Route size={14} />}
                        {pickedPolyline ? 'Changer de polyligne' : 'Sélectionner polyligne'}
                      </button>
                    </div>
                  ) : (
                    sortMode !== 'selection' && (
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Tolérance rangée/colonne
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={rowTolerance}
                          onChange={(e) => setRowTolerance(e.target.value)}
                          className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </label>
                    )
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={reverseOrder}
                      onChange={(e) => setReverseOrder(e.target.checked)}
                    />
                    Inverser le sens (numéroter de la fin vers le début)
                  </label>

                  {sortMode === 'polyline' && pickedPolyline && (
                    <div className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                      <Route size={13} />
                      {pickedPolyline.entityType} · Handle {pickedPolyline.handle} · Calque {pickedPolyline.layer} · L={pickedPolyline.length.toFixed(2)}
                      {polylineSorting && <Loader2 size={12} className="animate-spin" />}
                    </div>
                  )}
                </div>
              </div>

              {/* Sequence configuration */}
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
                    {availableAttributeTags.length === 0 ? (
                      <option value="">Aucun attribut disponible</option>
                    ) : (
                      availableAttributeTags.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag}
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Format
                  <select
                    value={attributeFormat}
                    onChange={(event) => {
                      const format = event.target.value as typeof attributeFormat;
                      setAttributeFormat(format);
                      setAttributeStart(format === 'numeric' ? '1' : format === 'alphabetic' ? 'A' : 'EQ-001');
                      setAttributeResult(null);
                    }}
                    disabled={attributeBusy || attributeRepairBusy}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-cyan-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="numeric">Numérique (1, 2, 3…)</option>
                    <option value="alphabetic">Alphabétique (A, B… Z, AA…)</option>
                    <option value="alphanumeric">Alphanumérique (ex. EQ-001, EQ-002…)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Départ {attributeFormat === 'alphanumeric' ? '/ modèle (avec zéro-padding)' : ''}
                  <input
                    type={attributeFormat === 'numeric' ? 'number' : 'text'}
                    step={attributeFormat === 'numeric' ? 'any' : undefined}
                    value={attributeStart}
                    onChange={(event) => {
                      setAttributeStart(event.target.value);
                      setAttributeResult(null);
                    }}
                    placeholder={attributeFormat === 'numeric' ? '1' : attributeFormat === 'alphabetic' ? 'A' : 'EQ-001'}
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

              {/* Live Order Preview */}
              {renumberPreview.rows.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between bg-slate-100 px-4 py-2 text-[11px] font-bold text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                    <span>Aperçu de l’ordre ({renumberPreview.rows.length} occurrence(s))</span>
                    {renumberPreview.error && (
                      <span className="text-rose-600 dark:text-rose-400">{renumberPreview.error}</span>
                    )}
                  </div>
                  <div className="max-h-52 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Handle</th>
                          <th className="px-3 py-2">X / Y</th>
                          <th className="px-3 py-2">Valeur actuelle</th>
                          <th className="px-3 py-2">→ Nouvelle valeur</th>
                          <th className="px-3 py-2 text-right">Zoom</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {renumberPreview.rows.slice(0, 200).map((row, idx) => (
                          <tr key={row.instance.instanceKey || row.instance.handle || idx} className="hover:bg-cyan-500/[0.04]">
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                            <td className="px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              {row.instance.handle}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500">
                              {row.instance.x.toFixed(2)}, {row.instance.y.toFixed(2)}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                              {row.hasTag ? row.currentText || '—' : <span className="text-amber-600">Tag absent</span>}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] font-bold text-cyan-700 dark:text-cyan-300">
                              {row.nextText}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  void zoomToInstance(row.instance);
                                }}
                                className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-cyan-500 hover:text-cyan-600 dark:border-slate-700 dark:text-slate-300"
                              >
                                Voir
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => {
                    void realignSelectedAttributes();
                  }}
                  disabled={
                    details?.isXRef ||
                    attributeBusy ||
                    attributeRepairBusy ||
                    loading ||
                    selectedInstanceHandles.length === 0 ||
                    !attributeTag
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-xs font-bold text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-500/30 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-500/10"
                  title="Reprendre la position, rotation et échelle depuis l’attribut de définition"
                >
                  {attributeRepairBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  Réaligner sur définition
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void renumberSelectedAttributes();
                  }}
                  disabled={
                    details?.isXRef ||
                    attributeBusy ||
                    attributeRepairBusy ||
                    loading ||
                    selectedInstanceHandles.length === 0 ||
                    !attributeTag ||
                    Boolean(renumberPreview.error)
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {attributeBusy ? <Loader2 size={14} className="animate-spin" /> : <ListOrdered size={14} />}
                  Numéroter dans AutoCAD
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
                        <div key={update.handle}>
                          {update.handle} · {update.tag} = {update.text}
                        </div>
                      ))}
                    </div>
                  )}
                  {attributeResult.skipped.length > 0 && (
                    <div className="mt-2 max-h-28 overflow-auto text-[10px] text-amber-800 dark:text-amber-300">
                      {attributeResult.skipped.map((item) => (
                        <div key={item.handle}>
                          {item.handle} · {item.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {attributeRepairResult && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs dark:border-amber-500/20 dark:bg-amber-500/5">
                  <p className="font-bold text-amber-900 dark:text-amber-300">
                    {attributeRepairResult.updated} attribut(s) réaligné(s)
                    {attributeRepairResult.skipped.length > 0 &&
                      ` · ${attributeRepairResult.skipped.length} occurrence(s) ignorée(s)`}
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
            </div>
          </section>
        )}

        {/* ===================== TAB 3: DYNAMIC BLOCK PROPERTIES ===================== */}
        {activePanel === 'dynamic' && (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {allDynamicPropsMeta.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-slate-500">
                <SlidersHorizontal size={28} className="text-slate-400" />
                <p className="font-bold text-slate-700 dark:text-slate-200">Aucun paramètre dynamique détecté</p>
                <p className="max-w-md text-xs text-slate-400">
                  Ce bloc est statique ou ne expose pas de paramètres dynamiques (visibilité, étirement, symétrie, rotation…).
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60 sm:px-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Modification en lot des paramètres dynamiques
                      </span>
                      <select
                        value={dynTarget}
                        onChange={(e) => setDynTarget(e.target.value as 'all' | 'selected')}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="all">Toute la liste ({details?.instances.length ?? 0})</option>
                        <option value="selected">Cochées ({selectedInstanceHandles.length})</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setSelectedHandles((details?.instances || []).map((i) => i.handle))}
                        className="text-[11px] font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                      >
                        Tout cocher
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedHandles([])}
                        className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                      >
                        Décocher
                      </button>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-500">
                      <input
                        type="checkbox"
                        checked={showReadonlyDyn}
                        onChange={(e) => setShowReadonlyDyn(e.target.checked)}
                      />
                      Afficher paramètres masqués / lecture seule
                    </label>
                  </div>

                  {editableVisibleDynProps.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {editableVisibleDynProps.map((prop) => {
                        const unit = formatUnitsBadge(prop.unitsType);
                        const val = dynBatchDraft[prop.name] ?? '';
                        const hasAllowed = prop.allowedValues && prop.allowedValues.length > 0;
                        return (
                          <label key={prop.name} className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <span className="flex items-center justify-between gap-1">
                              <span className="truncate" title={prop.description || prop.name}>
                                {prop.name}
                              </span>
                              {unit && <span className="text-[10px] text-slate-400">({unit})</span>}
                            </span>
                            {hasAllowed ? (
                              <select
                                value={val}
                                onChange={(e) =>
                                  setDynBatchDraft((prev) => ({ ...prev, [prop.name]: e.target.value }))
                                }
                                disabled={details?.isXRef || dynBatchBusy}
                                className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="">— Inchangé —</option>
                                {prop.allowedValues!.map((av) => (
                                  <option key={av} value={av}>
                                    {av}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={
                                  ['distance', 'area', 'angular'].includes((prop.unitsType || '').toLowerCase())
                                    ? 'number'
                                    : 'text'
                                }
                                step="any"
                                value={val}
                                placeholder="inchangé"
                                onChange={(e) =>
                                  setDynBatchDraft((prev) => ({ ...prev, [prop.name]: e.target.value }))
                                }
                                disabled={details?.isXRef || dynBatchBusy}
                                className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            )}
                          </label>
                        );
                      })}
                      <div className="flex items-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void applyBatchDynamicProperties();
                          }}
                          disabled={
                            details?.isXRef ||
                            dynBatchBusy ||
                            (dynTarget === 'selected' && selectedInstanceHandles.length === 0)
                          }
                          className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-cyan-700 disabled:opacity-50"
                        >
                          {dynBatchBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                          Appliquer au lot
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      <tr>
                        <th className="px-2 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={
                              visibleInstances.length > 0 &&
                              visibleInstances.every((inst) => selectedInstanceHandles.includes(inst.handle))
                            }
                            onChange={(event) => {
                              const visibleHandles = visibleInstances.map((i) => i.handle);
                              setSelectedHandles((prev) =>
                                event.target.checked
                                  ? Array.from(new Set([...prev, ...visibleHandles]))
                                  : prev.filter((h) => !visibleHandles.includes(h))
                              );
                            }}
                          />
                        </th>
                        <th className="px-3 py-3">Handle · Calque</th>
                        {visibleDynPropsInTable.map((prop) => (
                          <th key={prop.name} className="px-2 py-3">
                            {prop.name}
                            {prop.readOnly ? ' (RO)' : ''}
                          </th>
                        ))}
                        <th className="px-3 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {visibleInstances.map((instance) => {
                        const instProps = new Map<string, DynamicProperty>(
                          (instance.dynamicProperties || []).map((p): [string, DynamicProperty] => [p.name, p])
                        );
                        const rowDraft = dynRowDrafts[instance.handle] || {};
                        const isDirty = !!dynRowDirty[instance.handle];
                        const isSaving = !!dynRowSaving[instance.handle];

                        return (
                          <tr key={instance.instanceKey || instance.handle} className="hover:bg-cyan-500/[0.04]">
                            <td className="px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={selectedInstanceHandles.includes(instance.handle)}
                                onChange={(e) => {
                                  setSelectedHandles((prev) =>
                                    e.target.checked
                                      ? [...new Set([...prev, instance.handle])]
                                      : prev.filter((h) => h !== instance.handle)
                                  );
                                }}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                {instance.handle}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {instance.layer}
                                {instance.dynamicName ? ` · ${instance.dynamicName}` : ''}
                              </div>
                            </td>
                            {visibleDynPropsInTable.map((meta) => {
                              const prop = instProps.get(meta.name);
                              const val = rowDraft[meta.name] ?? prop?.value ?? '';
                              const allowed = prop?.allowedValues?.length ? prop.allowedValues : meta.allowedValues;
                              const disabled = details?.isXRef || !prop || prop.readOnly || isSaving;
                              return (
                                <td key={meta.name} className="px-2 py-2">
                                  {!prop ? (
                                    <span className="text-[10px] text-slate-400">—</span>
                                  ) : prop.readOnly ? (
                                    <span className="font-mono text-[11px] text-slate-500">{prop.value ?? '—'}</span>
                                  ) : allowed && allowed.length > 0 ? (
                                    <select
                                      value={val}
                                      disabled={disabled}
                                      onChange={(e) => {
                                        const nextVal = e.target.value;
                                        setDynRowDrafts((prev) => ({
                                          ...prev,
                                          [instance.handle]: { ...(prev[instance.handle] || {}), [meta.name]: nextVal },
                                        }));
                                        setDynRowDirty((prev) => ({ ...prev, [instance.handle]: true }));
                                      }}
                                      className="w-36 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                    >
                                      {!allowed.includes(val) && val && <option value={val}>{val}</option>}
                                      {allowed.map((av) => (
                                        <option key={av} value={av}>
                                          {av}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type={
                                        ['distance', 'area', 'angular'].includes((prop.unitsType || '').toLowerCase())
                                          ? 'number'
                                          : 'text'
                                      }
                                      step="any"
                                      value={val}
                                      disabled={disabled}
                                      onChange={(e) => {
                                        const nextVal = e.target.value;
                                        setDynRowDrafts((prev) => ({
                                          ...prev,
                                          [instance.handle]: { ...(prev[instance.handle] || {}), [meta.name]: nextVal },
                                        }));
                                        setDynRowDirty((prev) => ({ ...prev, [instance.handle]: true }));
                                      }}
                                      className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                    />
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {isDirty && (
                                  <button
                                    type="button"
                                    disabled={isSaving || details?.isXRef}
                                    onClick={() => {
                                      void saveSingleDynamicRow(instance);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-cyan-700 disabled:opacity-50"
                                  >
                                    {isSaving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                                    Appliquer
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    void zoomToInstance(instance);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] font-bold text-slate-600 hover:border-cyan-500 hover:text-cyan-600 dark:border-slate-700 dark:text-slate-300"
                                >
                                  <Crosshair size={11} />
                                  Zoom
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* ===================== TAB 4: EXCEL <-> AUTOCAD VIA HANDLE ===================== */}
        {activePanel === 'excel' && (
          <section className="min-h-0 flex-1 overflow-auto p-5 sm:p-7">
            <div className="mx-auto max-w-4xl space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                {/* Export Card */}
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div>
                    <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                      <FileDown size={18} />
                      <h3 className="text-sm font-black">1. Exporter vers Excel (.xlsx)</h3>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Exporte les <strong>{details?.instances.length ?? 0}</strong> occurrences avec leur{' '}
                      <code className="rounded bg-slate-200 px-1 py-0.5 text-[11px] dark:bg-slate-800">Handle</code>, calque,
                      coordonnées, <strong>{availableAttributeTags.length}</strong> attribut(s) (<code className="text-[11px]">ATTR:*</code>) et{' '}
                      <strong>{editableVisibleDynProps.length}</strong> paramètre(s) dynamique(s) (<code className="text-[11px]">DYN:*</code>).
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={exportInstancesBrowser}
                      disabled={!details || details.instances.length === 0 || loading}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <FileDown size={14} />
                      Télécharger .xlsx
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void exportInstancesNative();
                      }}
                      disabled={!details || details.instances.length === 0 || loading}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Enregistrer sous (Windows)…
                    </button>
                  </div>
                </div>

                {/* Import Card */}
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div>
                    <div className="flex items-center gap-2 text-cyan-700 dark:text-cyan-400">
                      <Upload size={18} />
                      <h3 className="text-sm font-black">2. Réimporter depuis Excel via Handle</h3>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Modifiez les valeurs dans Excel sans altérer la colonne <strong>Handle</strong>, puis chargez le fichier
                      ci-dessous pour prévisualiser les différences et mettre à jour exactement les mêmes entités dans AutoCAD.
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <input
                      ref={excelInputRef}
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        void handleExcelFileSelected(e);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => excelInputRef.current?.click()}
                      disabled={!details || details.isXRef || loading || importBusy}
                      className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-cyan-700 disabled:opacity-50"
                    >
                      <Upload size={14} />
                      Charger un fichier .xlsx modifié
                    </button>
                    {parsedImport && (
                      <button
                        type="button"
                        onClick={() => setParsedImport(null)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        Effacer
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {importResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs dark:border-emerald-500/20 dark:bg-emerald-500/5">
                  <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 size={16} />
                    Import terminé : {importResult.updated} occurrence(s) modifiée(s) ({importResult.attributesUpdated} attribut(s),{' '}
                    {importResult.dynamicPropsUpdated} paramètre(s) dynamique(s))
                  </div>
                  {importResult.skipped.length > 0 && (
                    <div className="mt-2 space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
                      {importResult.skipped.map((s, idx) => (
                        <div key={`${s.handle}-${idx}`}>
                          {s.handle} · {s.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {parsedImport && (
                <div className="space-y-4 rounded-2xl border border-slate-200 p-5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        Aperçu des modifications · {parsedImport.fileName}
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {parsedImport.totalRows} ligne(s) lue(s) · {parsedImport.matchedHandles.length} Handle(s) reconnus ·{' '}
                        {filteredImportDiffs.length} changement(s) à appliquer
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={importApplyAttributes}
                          onChange={(e) => setImportApplyAttributes(e.target.checked)}
                        />
                        Attributs
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={importApplyDynamic}
                          onChange={(e) => setImportApplyDynamic(e.target.checked)}
                        />
                        Paramètres dynamiques
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={importApplyGeometry}
                          onChange={(e) => setImportApplyGeometry(e.target.checked)}
                        />
                        Calque & Géométrie
                      </label>
                    </div>
                  </div>

                  {parsedImport.unknownHandles.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-300">
                      {parsedImport.unknownHandles.length} Handle(s) ignoré(s) car absents de ce bloc :{' '}
                      <span className="font-mono">{parsedImport.unknownHandles.slice(0, 12).join(', ')}</span>
                    </div>
                  )}

                  {filteredImportDiffs.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40">
                      Aucune différence active selon les filtres cochés.
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2">Handle</th>
                            <th className="px-3 py-2">Calque</th>
                            <th className="px-3 py-2">Champ</th>
                            <th className="px-3 py-2">AutoCAD actuel</th>
                            <th className="px-3 py-2">→ Valeur Excel</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredImportDiffs.map((diff, idx) => (
                            <tr key={`${diff.handle}-${diff.field}-${idx}`}>
                              <td className="px-3 py-1.5 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                {diff.handle}
                              </td>
                              <td className="px-3 py-1.5 text-[11px] text-slate-500">{diff.layer}</td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                                {diff.field}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-400 line-through">
                                {diff.oldValue || '∅'}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                {diff.newValue || '∅'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        void applyImportedExcelToAutoCAD();
                      }}
                      disabled={importBusy || filteredImportDiffs.length === 0 || details?.isXRef}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {importBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Appliquer dans AutoCAD ({filteredImportDiffs.length} changement(s))
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>
            {activePanel === 'occurrences'
              ? 'Position = point d’insertion. Les modifications sont synchronisées automatiquement; rotation en degrés.'
              : activePanel === 'attributes'
              ? 'Aperçu en temps réel du tri spatial ou sur polyligne. Une seule transaction annulable (UNDO) dans AutoCAD.'
              : activePanel === 'dynamic'
              ? 'Modification atomique des états de visibilité, longueurs, angles et symétries dans AutoCAD.'
              : 'Liaison stricte par Handle DWG : modifiez le classeur dans Excel puis réimportez sans risquer de doublons.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            Fermer
          </button>
        </footer>
      </section>
    </div>
  );
};

export default BlockInstanceEditor;
