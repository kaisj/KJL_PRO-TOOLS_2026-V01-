import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowLeftRight,
  Box,
  CheckCircle2,
  FileCode2,
  FolderOpen,
  HardDrive,
  Info,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BrowseFsResponse,
  CADHeartbeat,
  CADService,
  ExternalDrawingBlockInfo,
  OpenDrawing,
} from '../../bridge';
import BlockThumbnail from '../BlockThumbnail';
import { useToast } from '../ToastContext';
import { matchesWildcard } from '../../utils/wildcardMatch';

export interface BlockDefinitionSummary {
  name: string;
  displayName?: string;
  type: 'Static' | 'Dynamic';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  isXrefContent?: boolean;
  xrefName?: string;
  path: string;
}

interface BlockReplacePanelProps {
  activeFile: string;
  isConnected: boolean;
  blocks: BlockDefinitionSummary[];
  selectedBlockNames: string[];
  activeBlockName: string | null;
  onReplaced: (targetBlockName: string) => void | Promise<void>;
}

type ReplaceSourceMode = 'drawing' | 'other_drawing' | 'disk_file';

const BlockReplacePanel: React.FC<BlockReplacePanelProps> = ({
  activeFile,
  isConnected,
  blocks,
  selectedBlockNames,
  activeBlockName,
  onReplaced,
}) => {
  const { addToast } = useToast();

  const sourceBlockNames = useMemo(() => {
    const raw = selectedBlockNames.length > 0
      ? selectedBlockNames
      : (activeBlockName ? [activeBlockName] : []);
    return raw.filter((name) => {
      const def = blocks.find((b) => b.name === name);
      return !def?.isXrefContent;
    });
  }, [selectedBlockNames, activeBlockName, blocks]);

  const sourceSet = useMemo(
    () => new Set(sourceBlockNames.map((n) => n.toUpperCase())),
    [sourceBlockNames]
  );

  const [sourceMode, setSourceMode] = useState<ReplaceSourceMode>('drawing');

  // Mode 1: Existing block in active drawing
  const [drawingFilter, setDrawingFilter] = useState('');
  const [selectedDrawingTarget, setSelectedDrawingTarget] = useState('');

  // Mode 2: Block inside another drawing (open or on disk)
  const [openDrawings, setOpenDrawings] = useState<OpenDrawing[]>(
    () => CADHeartbeat.getState().open_documents || []
  );
  const [otherDrawingPath, setOtherDrawingPath] = useState('');
  const [otherDrawingSourceType, setOtherDrawingSourceType] = useState<'open_document' | 'file'>('open_document');
  const [externalBlocks, setExternalBlocks] = useState<ExternalDrawingBlockInfo[]>([]);
  const [externalDrawingLabel, setExternalDrawingLabel] = useState('');
  const [externalLoading, setExternalLoading] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [externalFilter, setExternalFilter] = useState('');
  const [selectedExternalBlock, setSelectedExternalBlock] = useState('');
  const [customTargetName, setCustomTargetName] = useState('');

  // Mode 3: Block file on disk
  const [diskFilePath, setDiskFilePath] = useState('');
  const [diskTargetName, setDiskTargetName] = useState('');

  // In-app file browser modal (for headless or quick browsing)
  const [fsBrowserTarget, setFsBrowserTarget] = useState<'other_drawing' | 'disk_file' | null>(null);
  const [fsListing, setFsListing] = useState<BrowseFsResponse | null>(null);
  const [fsLoading, setFsLoading] = useState(false);

  // Replacement options
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [scope, setScope] = useState<'all_layouts' | 'model_only'>('all_layouts');
  const [includeNested, setIncludeNested] = useState(false);
  const [preserveLayer, setPreserveLayer] = useState(true);
  const [preserveRotation, setPreserveRotation] = useState(true);
  const [preserveScale, setPreserveScale] = useState(true);
  const [preserveAttributes, setPreserveAttributes] = useState(true);
  const [purgeOldBlocks, setPurgeOldBlocks] = useState(false);

  // Execution / Dry-run state
  const [running, setRunning] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<{
    matchedCount: number;
    sourceCounts: Record<string, number>;
  } | null>(null);
  const [lastResult, setLastResult] = useState<{
    replacedCount: number;
    matchedCount: number;
    lockedSkipped: number;
    targetBlockName: string;
    targetOrigin?: { x: number; y: number; z: number };
    purgedOldBlocks: string[];
  } | null>(null);

  useEffect(() => {
    const unsub = CADHeartbeat.subscribe((st) => {
      setOpenDrawings(st.open_documents || []);
    });
    return () => unsub();
  }, []);

  // Reset dryRun & lastResult whenever source selection or target changes
  useEffect(() => {
    setDryRunResult(null);
  }, [sourceBlockNames, sourceMode, selectedDrawingTarget, otherDrawingPath, selectedExternalBlock, diskFilePath, scope, includeNested]);

  // Clear invalid target if user selects the same block in source
  useEffect(() => {
    if (selectedDrawingTarget && sourceSet.has(selectedDrawingTarget.toUpperCase())) {
      setSelectedDrawingTarget('');
    }
  }, [sourceSet, selectedDrawingTarget]);

  const otherOpenDrawings = useMemo(
    () =>
      openDrawings.filter(
        (d) => !d.is_active && d.name.toLowerCase() !== (activeFile || '').toLowerCase()
      ),
    [openDrawings, activeFile]
  );

  const availableDrawingTargets = useMemo(() => {
    const q = drawingFilter.trim();
    return blocks.filter((b) => {
      if (b.isXRef || b.name.startsWith('*')) return false;
      if (sourceSet.has(b.name.toUpperCase())) return false;
      if (q && !matchesWildcard(b.name, q)) return false;
      return true;
    });
  }, [blocks, drawingFilter, sourceSet]);

  const filteredExternalBlocks = useMemo(() => {
    const q = externalFilter.trim();
    if (!q) return externalBlocks;
    return externalBlocks.filter((b) => matchesWildcard(b.name, q));
  }, [externalBlocks, externalFilter]);

  const selectedExternalInfo = useMemo(
    () => externalBlocks.find((b) => b.name === selectedExternalBlock) || null,
    [externalBlocks, selectedExternalBlock]
  );

  const primarySourceName = sourceBlockNames[0] || '';
  const totalEstimatedSourceCount = useMemo(
    () =>
      sourceBlockNames.reduce((acc, n) => {
        const match = blocks.find((b) => b.name.toUpperCase() === n.toUpperCase());
        return acc + (match?.count || 0);
      }, 0),
    [blocks, sourceBlockNames]
  );

  const inspectOtherDrawing = async (
    drawingRef: string,
    kind: 'open_document' | 'file'
  ) => {
    const clean = drawingRef.trim();
    if (!clean) return;
    setOtherDrawingPath(clean);
    setOtherDrawingSourceType(kind);
    setExternalLoading(true);
    setExternalError(null);
    setExternalBlocks([]);
    setSelectedExternalBlock('');
    setCustomTargetName('');

    try {
      const res = await CADService.inspectExternalDrawing({
        sourceType: kind,
        drawing: clean,
        includePreviews: true,
        maxPreviewCount: 60,
      });
      if (!res?.success) {
        throw new Error(res?.error || 'Impossible de lire les définitions de blocs.');
      }
      setExternalDrawingLabel(res.drawingName || clean);
      setExternalBlocks(Array.isArray(res.blocks) ? res.blocks : []);
      if (res.blocks?.length > 0) {
        setSelectedExternalBlock(res.blocks[0].name);
      } else {
        setExternalError('Aucun bloc utilisateur trouvé dans ce dessin.');
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      setExternalError(msg);
      addToast(`Lecture du dessin source impossible : ${msg}`, 'error');
    } finally {
      setExternalLoading(false);
    }
  };

  const openFsBrowser = async (target: 'other_drawing' | 'disk_file', initialPath = '') => {
    setFsBrowserTarget(target);
    setFsLoading(true);
    try {
      const listing = await CADService.browseFileSystem(initialPath, true);
      setFsListing(listing);
    } catch (err: any) {
      addToast(`Explorateur de fichiers impossible : ${err?.message || String(err)}`, 'error');
      setFsBrowserTarget(null);
    } finally {
      setFsLoading(false);
    }
  };

  const navigateFsBrowser = async (path: string) => {
    setFsLoading(true);
    try {
      const listing = await CADService.browseFileSystem(path, true);
      setFsListing(listing);
    } catch (err: any) {
      addToast(`Dossier inaccessible : ${err?.message || String(err)}`, 'error');
    } finally {
      setFsLoading(false);
    }
  };

  const handleSelectFsFile = (filePath: string) => {
    const target = fsBrowserTarget;
    setFsBrowserTarget(null);
    if (target === 'other_drawing') {
      inspectOtherDrawing(filePath, 'file');
    } else if (target === 'disk_file') {
      applyDiskFileSelection(filePath);
    }
  };

  const applyDiskFileSelection = (filePath: string) => {
    const clean = filePath.trim();
    setDiskFilePath(clean);
    const base = clean.split(/[/\\]/).pop() || '';
    const withoutExt = base.replace(/\.(dwg|dxf)$/i, '').trim();
    if (withoutExt) {
      setDiskTargetName(withoutExt.replace(/[<>/\\":;?*|,=`]/g, '_'));
    }
  };

  const handlePickNativeFile = async (target: 'other_drawing' | 'disk_file') => {
    try {
      const initial = target === 'other_drawing' ? otherDrawingPath : diskFilePath;
      const title =
        target === 'other_drawing'
          ? 'Sélectionner un dessin AutoCAD (.dwg / .dxf)'
          : 'Sélectionner un fichier bloc (.dwg / .dxf)';
      const res = await CADService.pickCadFile(initial, title);
      if (res?.headless) {
        await openFsBrowser(target);
        return;
      }
      if (res?.cancelled || !res?.path) return;
      if (target === 'other_drawing') {
        await inspectOtherDrawing(res.path, 'file');
      } else {
        applyDiskFileSelection(res.path);
      }
    } catch {
      await openFsBrowser(target);
    }
  };

  const canExecute = useMemo(() => {
    if (!isConnected || !activeFile || sourceBlockNames.length === 0 || running) return false;
    if (sourceMode === 'drawing') return Boolean(selectedDrawingTarget);
    if (sourceMode === 'other_drawing') return Boolean(otherDrawingPath && selectedExternalBlock);
    return Boolean(diskFilePath.trim());
  }, [
    isConnected,
    activeFile,
    sourceBlockNames.length,
    running,
    sourceMode,
    selectedDrawingTarget,
    otherDrawingPath,
    selectedExternalBlock,
    diskFilePath,
  ]);

  const buildPayload = (dryRun: boolean) => ({
    expectedDocument: activeFile,
    sourceBlockNames,
    sourceMode,
    targetBlockName:
      sourceMode === 'drawing'
        ? selectedDrawingTarget
        : sourceMode === 'other_drawing'
          ? customTargetName.trim() || selectedExternalBlock
          : diskTargetName.trim() || undefined,
    sourceDrawing: sourceMode === 'other_drawing' ? otherDrawingPath.trim() : undefined,
    sourceBlockInDrawing: sourceMode === 'other_drawing' ? selectedExternalBlock : undefined,
    sourceFilePath: sourceMode === 'disk_file' ? diskFilePath.trim() : undefined,
    overwriteExisting,
    scope,
    includeNested,
    preserveLayer,
    preserveRotation,
    preserveScale,
    preserveAttributes,
    purgeOldBlocks,
    dryRun,
  });

  const handleDryRun = async () => {
    if (!isConnected || sourceBlockNames.length === 0) return;
    setRunning(true);
    try {
      const res = await CADService.replaceBlocks(buildPayload(true));
      if (!res?.success) {
        throw new Error(res?.error || 'Vérification impossible');
      }
      setDryRunResult({
        matchedCount: res.matchedCount ?? 0,
        sourceCounts: res.sourceCounts || {},
      });
      addToast(`${res.matchedCount ?? 0} occurrence(s) à remplacer trouvée(s).`, 'info');
    } catch (err: any) {
      addToast(`Vérification impossible : ${err?.message || String(err)}`, 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleExecuteReplace = async () => {
    if (!canExecute) return;
    setRunning(true);
    setLastResult(null);
    try {
      const res = await CADService.replaceBlocks(buildPayload(false));
      if (!res?.success && (res?.replacedCount ?? 0) === 0) {
        throw new Error(res?.error || 'Échec du remplacement');
      }
      const replaced = res.replacedCount ?? 0;
      const locked = res.lockedSkipped ?? 0;
      const targetName = res.targetBlockName || selectedDrawingTarget || selectedExternalBlock || diskTargetName;
      setLastResult({
        replacedCount: replaced,
        matchedCount: res.matchedCount ?? replaced,
        lockedSkipped: locked,
        targetBlockName: targetName,
        targetOrigin: res.targetOrigin,
        purgedOldBlocks: Array.isArray(res.purgedOldBlocks) ? res.purgedOldBlocks : [],
      });
      addToast(
        `${replaced} occurrence(s) remplacée(s) par "${targetName}" (point de base → point de base)` +
          (locked > 0 ? ` · ${locked} sur calque verrouillé ignorée(s)` : '') +
          '.',
        locked > 0 || (res.failedCount ?? 0) > 0 ? 'info' : 'success'
      );
      await onReplaced(targetName);
    } catch (err: any) {
      addToast(`Remplacement impossible : ${err?.message || String(err)}`, 'error');
    } finally {
      setRunning(false);
    }
  };

  const renderTargetPreview = () => {
    if (sourceMode === 'drawing' && selectedDrawingTarget) {
      return (
        <BlockThumbnail
          blockName={selectedDrawingTarget}
          docKey={activeFile}
          showOriginCrosshair
          eager
          iconSize={24}
          className="w-full h-full"
        />
      );
    }
    if (sourceMode === 'other_drawing' && selectedExternalInfo) {
      return (
        <BlockThumbnail
          inlinePreview={{
            svg: selectedExternalInfo.svg,
            originX: selectedExternalInfo.previewOriginX,
            originY: selectedExternalInfo.previewOriginY,
          }}
          showOriginCrosshair
          eager
          iconSize={24}
          className="w-full h-full"
        />
      );
    }
    if (sourceMode === 'disk_file' && diskFilePath.trim()) {
      return (
        <BlockThumbnail
          mode="asset"
          asset={{
            key: `replace_disk:${diskFilePath.trim()}`,
            filePath: diskFilePath.trim(),
            path: diskFilePath.trim(),
          }}
          showOriginCrosshair
          eager
          iconSize={24}
          className="w-full h-full"
        />
      );
    }
    return <Box size={22} className="text-slate-300 dark:text-slate-700" />;
  };

  const targetDisplayName =
    sourceMode === 'drawing'
      ? selectedDrawingTarget || 'Choisir un bloc...'
      : sourceMode === 'other_drawing'
        ? customTargetName.trim() || selectedExternalBlock || 'Choisir un bloc...'
        : diskTargetName.trim() || 'Choisir un fichier...';

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* In-app File Explorer Modal (fallback / quick browser) */}
      {fsBrowserTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen size={16} className="text-indigo-500" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Choisir un fichier .DWG / .DXF
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFsBrowserTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>

            {fsListing && (
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                {fsListing.currentPath && (
                  <button
                    type="button"
                    onClick={() => navigateFsBrowser(fsListing.parentPath || '')}
                    className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 font-bold hover:bg-indigo-500 hover:text-white transition-colors"
                  >
                    ..
                  </button>
                )}
                <span className="truncate">{fsListing.currentPath || 'Poste de travail / Accès rapides'}</span>
              </div>
            )}

            <div className="flex-1 overflow-auto custom-scrollbar p-4 space-y-2">
              {fsLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 size={22} className="animate-spin text-indigo-500" />
                </div>
              ) : fsListing ? (
                <>
                  {!fsListing.currentPath && fsListing.quickPlaces?.length > 0 && (
                    <div className="space-y-1 mb-3">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Accès rapides</span>
                      {fsListing.quickPlaces.map((qp) => (
                        <button
                          key={qp.path}
                          type="button"
                          onClick={() => navigateFsBrowser(qp.path)}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-indigo-50 dark:hover:bg-indigo-500/10 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200"
                        >
                          <FolderOpen size={14} className="text-indigo-500 shrink-0" />
                          <span className="truncate">{qp.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {fsListing.directories.map((dir) => (
                    <button
                      key={dir.path}
                      type="button"
                      onClick={() => navigateFsBrowser(dir.path)}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <FolderOpen size={14} className="text-amber-500 shrink-0" />
                      <span className="truncate">{dir.name}</span>
                    </button>
                  ))}

                  {(fsListing.files || []).map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => handleSelectFsFile(file.path)}
                      className="w-full text-left px-3 py-2 rounded-xl bg-indigo-50/50 dark:bg-indigo-500/5 hover:bg-indigo-500 hover:text-white border border-indigo-200/70 dark:border-indigo-500/20 flex items-center gap-2 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 transition-colors"
                    >
                      <FileCode2 size={14} className="shrink-0" />
                      <span className="truncate">{file.name}</span>
                    </button>
                  ))}

                  {fsListing.directories.length === 0 && (fsListing.files || []).length === 0 && (
                    <p className="text-center text-xs text-slate-400 py-8">
                      Aucun sous-dossier ni fichier .dwg/.dxf dans ce répertoire.
                    </p>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Main Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20 rounded-[2rem] p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight size={16} className="text-indigo-500" strokeWidth={2.5} />
            <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">
              REMPLACER BLOC (POINT DE BASE)
            </h4>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[8px] font-black bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 uppercase">
            Base → Base
          </span>
        </div>

        {/* 1. Source Block(s) to replace */}
        <div className="bg-slate-50 dark:bg-slate-950 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">
              {selectedBlockNames.length > 0 ? 'BLOC(S) COCHÉ(S) À REMPLACER' : 'BLOC ACTIF À REMPLACER'}
            </span>
            <span className="text-[9px] font-black text-indigo-600 dark:text-indigo-400">
              {sourceBlockNames.length} type(s) · ~{totalEstimatedSourceCount} occ.
            </span>
          </div>

          {sourceBlockNames.length === 0 ? (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold leading-snug">
              Sélectionnez ou cochez au moins un bloc dans la liste à droite pour le remplacer.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-auto custom-scrollbar">
              {sourceBlockNames.map((name) => {
                const info = blocks.find((b) => b.name === name);
                return (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 max-w-full"
                    title={name}
                  >
                    <span className="truncate max-w-[140px]">{name}</span>
                    <span className="text-[9px] font-mono text-slate-400">({info?.count ?? 0})</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Side-by-side Base Point -> Base Point alignment visual */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-3">
          <div className="flex flex-col items-center gap-1 min-w-0">
            <div className="w-16 h-16 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 flex items-center justify-center">
              {primarySourceName ? (
                <BlockThumbnail
                  blockName={primarySourceName}
                  docKey={activeFile}
                  showOriginCrosshair
                  eager
                  iconSize={22}
                  className="w-full h-full"
                />
              ) : (
                <Box size={22} className="text-slate-300 dark:text-slate-700" />
              )}
            </div>
            <span className="text-[9px] font-bold text-slate-600 dark:text-slate-300 truncate max-w-full" title={primarySourceName}>
              {sourceBlockNames.length > 1 ? `${primarySourceName} (+${sourceBlockNames.length - 1})` : primarySourceName || 'Source'}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1 px-1">
            <div className="w-7 h-7 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <ArrowRight size={14} strokeWidth={2.5} />
            </div>
            <span className="text-[7px] font-black uppercase text-slate-400 text-center leading-tight">
              Point de base
            </span>
          </div>

          <div className="flex flex-col items-center gap-1 min-w-0">
            <div className="w-16 h-16 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300/70 dark:border-indigo-500/30 p-1 flex items-center justify-center">
              {renderTargetPreview()}
            </div>
            <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 truncate max-w-full" title={targetDisplayName}>
              {targetDisplayName}
            </span>
          </div>
        </div>

        {/* 3. Replacement Source Origin Selector (3 Modes) */}
        <div className="space-y-2">
          <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block pl-1">
            PROVENANCE DU BLOC DE REMPLACEMENT
          </span>
          <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setSourceMode('drawing')}
              className={`py-2 px-1.5 rounded-lg text-[9px] font-black uppercase tracking-tight transition-all flex items-center justify-center gap-1 ${
                sourceMode === 'drawing'
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Layers size={11} /> Dessin actif
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('other_drawing')}
              className={`py-2 px-1.5 rounded-lg text-[9px] font-black uppercase tracking-tight transition-all flex items-center justify-center gap-1 ${
                sourceMode === 'other_drawing'
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileCode2 size={11} /> Autre dessin
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('disk_file')}
              className={`py-2 px-1.5 rounded-lg text-[9px] font-black uppercase tracking-tight transition-all flex items-center justify-center gap-1 ${
                sourceMode === 'disk_file'
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <HardDrive size={11} /> Fichier PC
            </button>
          </div>
        </div>

        {/* Mode 1 UI: Block inside active drawing */}
        {sourceMode === 'drawing' && (
          <div className="space-y-2.5">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Rechercher un bloc (n*, *n, *n*)..."
                value={drawingFilter}
                onChange={(e) => setDrawingFilter(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-8 pr-8 text-[11px] font-bold text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
              />
              {drawingFilter && (
                <button
                  type="button"
                  onClick={() => setDrawingFilter('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="max-h-48 overflow-auto custom-scrollbar space-y-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl p-2">
              {availableDrawingTargets.length === 0 ? (
                <p className="text-[10px] text-slate-400 text-center py-6 italic">
                  Aucun bloc cible compatible trouvé dans le dessin.
                </p>
              ) : (
                availableDrawingTargets.slice(0, 80).map((b) => {
                  const chosen = selectedDrawingTarget === b.name;
                  return (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => setSelectedDrawingTarget(b.name)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left transition-all ${
                        chosen
                          ? 'bg-indigo-500 text-white shadow-sm'
                          : 'hover:bg-white dark:hover:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-0.5 shrink-0">
                        <BlockThumbnail
                          blockName={b.name}
                          docKey={activeFile}
                          showOriginCrosshair
                          iconSize={14}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[10px] font-black truncate">{b.name}</div>
                        <div className={`text-[8px] font-mono ${chosen ? 'text-indigo-100' : 'text-slate-400'}`}>
                          {b.type} · {b.count} occ.
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Mode 2 UI: Block inside another drawing (open in AutoCAD or on disk) */}
        {sourceMode === 'other_drawing' && (
          <div className="space-y-2.5">
            {otherOpenDrawings.length > 0 && (
              <div className="space-y-1">
                <span className="text-[8px] font-black text-slate-400 uppercase tracking-wider block pl-1">
                  Dessins actuellement ouverts dans AutoCAD
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {otherOpenDrawings.map((docItem) => {
                    const ref = docItem.path || docItem.name;
                    const active = otherDrawingPath === ref;
                    return (
                      <button
                        key={ref}
                        type="button"
                        onClick={() => inspectOtherDrawing(ref, 'open_document')}
                        className={`px-2.5 py-1.5 rounded-xl text-[9px] font-bold border transition-all truncate max-w-full ${
                          active
                            ? 'bg-indigo-500 text-white border-indigo-500 shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                        }`}
                        title={docItem.path || docItem.name}
                      >
                        {docItem.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <span className="text-[8px] font-black text-slate-400 uppercase tracking-wider block pl-1">
                Ou sélectionner un fichier DWG / DXF externe
              </span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Chemin vers un autre dessin (.dwg / .dxf)..."
                  value={otherDrawingPath}
                  onChange={(e) => setOtherDrawingPath(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[10px] font-mono text-slate-700 dark:text-slate-300 outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => inspectOtherDrawing(otherDrawingPath, otherDrawingSourceType)}
                  disabled={!otherDrawingPath.trim() || externalLoading}
                  title="Charger les blocs de ce dessin"
                  className="px-2.5 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 rounded-xl text-[9px] font-black uppercase disabled:opacity-40"
                >
                  <RefreshCw size={13} className={externalLoading ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => handlePickNativeFile('other_drawing')}
                  title="Parcourir le PC"
                  className="px-2.5 py-2 bg-slate-100 dark:bg-slate-850 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300"
                >
                  <FolderOpen size={14} />
                </button>
              </div>
            </div>

            {externalLoading ? (
              <div className="flex items-center justify-center gap-2 py-6 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-500">
                <Loader2 size={14} className="animate-spin text-indigo-500" />
                Lecture des définitions de blocs...
              </div>
            ) : externalError ? (
              <p className="text-[10px] text-rose-500 bg-rose-500/5 border border-rose-500/20 rounded-xl p-2.5">
                {externalError}
              </p>
            ) : externalBlocks.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[8px] font-black text-slate-400 uppercase px-1">
                  <span className="truncate">{externalDrawingLabel}</span>
                  <span>{externalBlocks.length} bloc(s)</span>
                </div>
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Filtrer les blocs (n*, *n, *n*)..."
                    value={externalFilter}
                    onChange={(e) => setExternalFilter(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-1.5 pl-8 pr-8 text-[10px] font-bold text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
                  />
                  {externalFilter && (
                    <button
                      type="button"
                      onClick={() => setExternalFilter('')}
                      aria-label="Effacer le filtre"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="max-h-40 overflow-auto custom-scrollbar space-y-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl p-2">
                  {filteredExternalBlocks.slice(0, 80).map((b) => {
                    const chosen = selectedExternalBlock === b.name;
                    return (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => setSelectedExternalBlock(b.name)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left transition-all ${
                          chosen
                            ? 'bg-indigo-500 text-white shadow-sm'
                            : 'hover:bg-white dark:hover:bg-slate-900 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-0.5 shrink-0">
                          <BlockThumbnail
                            inlinePreview={{
                              svg: b.svg,
                              originX: b.previewOriginX,
                              originY: b.previewOriginY,
                            }}
                            showOriginCrosshair
                            iconSize={14}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] font-black truncate">{b.name}</div>
                          <div className={`text-[8px] font-mono truncate ${chosen ? 'text-indigo-100' : 'text-slate-400'}`}>
                            {b.type} · Base ({b.originX.toFixed(1)}, {b.originY.toFixed(1)})
                            {b.hasAttributes ? ' · Attr' : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider block mb-1 pl-1">
                    Nom dans le dessin actif (optionnel)
                  </label>
                  <input
                    type="text"
                    placeholder={selectedExternalBlock || 'Conserver le nom source'}
                    value={customTargetName}
                    onChange={(e) => setCustomTargetName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Mode 3 UI: Block file (.dwg / .dxf) on disk */}
        {sourceMode === 'disk_file' && (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <span className="text-[8px] font-black text-slate-400 uppercase tracking-wider block pl-1">
                Fichier bloc sur le disque dur (.dwg / .dxf)
              </span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="C:\Bibliotheque\MonBloc.dwg"
                  value={diskFilePath}
                  onChange={(e) => applyDiskFileSelection(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[10px] font-mono text-slate-700 dark:text-slate-300 outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => handlePickNativeFile('disk_file')}
                  className="px-3 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 rounded-xl text-[9px] font-black uppercase flex items-center gap-1"
                  title="Choisir un fichier .dwg ou .dxf"
                >
                  <FolderOpen size={13} /> Parcourir
                </button>
              </div>
            </div>

            <div>
              <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider block mb-1 pl-1">
                Nom du bloc après import
              </label>
              <input
                type="text"
                placeholder="Nom du bloc importé..."
                value={diskTargetName}
                onChange={(e) => setDiskTargetName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[11px] font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={() => openFsBrowser('disk_file')}
              className="text-[9px] font-bold text-indigo-500 hover:underline pl-1"
            >
              Ouvrir l’explorateur intégré de dossiers...
            </button>
          </div>
        )}

        {/* 4. Options */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2.5">
          <div className="space-y-1">
            <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block pl-1">
              PORTÉE DU REMPLACEMENT
            </span>
            <div className="grid grid-cols-2 gap-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-0.5 rounded-xl text-[9px] font-black">
              <button
                type="button"
                onClick={() => setScope('all_layouts')}
                className={`py-1.5 rounded-lg transition-all ${
                  scope === 'all_layouts'
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Tous les espaces
              </button>
              <button
                type="button"
                onClick={() => setScope('model_only')}
                className={`py-1.5 rounded-lg transition-all ${
                  scope === 'model_only'
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Espace Objet seul
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={preserveLayer}
                onChange={(e) => setPreserveLayer(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Garder calque</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={preserveRotation}
                onChange={(e) => setPreserveRotation(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Garder rotation</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={preserveScale}
                onChange={(e) => setPreserveScale(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Garder échelle</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={preserveAttributes}
                onChange={(e) => setPreserveAttributes(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Garder attributs</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={includeNested}
                onChange={(e) => setIncludeNested(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Blocs imbriqués</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <input
                type="checkbox"
                checked={purgeOldBlocks}
                onChange={(e) => setPurgeOldBlocks(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="truncate">Purger l’ancien</span>
            </label>
          </div>

          {sourceMode !== 'drawing' && (
            <label className="flex items-center gap-2 cursor-pointer bg-indigo-500/5 px-3 py-2 rounded-xl border border-indigo-500/20 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Mettre à jour la définition si un bloc du même nom existe déjà</span>
            </label>
          )}
        </div>

        {/* Dry-run & Results */}
        {dryRunResult && (
          <div className="bg-indigo-500/5 border border-indigo-500/20 rounded-xl px-3 py-2 text-[10px] text-indigo-700 dark:text-indigo-300 font-bold">
            {dryRunResult.matchedCount} occurrence(s) détectée(s) dans la portée sélectionnée.
          </div>
        )}

        {lastResult && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2.5 space-y-1 text-[10px] text-emerald-700 dark:text-emerald-300">
            <div className="flex items-center gap-1.5 font-black uppercase">
              <CheckCircle2 size={13} />
              <span>{lastResult.replacedCount} occurrence(s) remplacée(s)</span>
            </div>
            <p className="font-mono text-[9px]">
              Cible : {lastResult.targetBlockName}
              {lastResult.targetOrigin
                ? ` · Base (${lastResult.targetOrigin.x.toFixed(2)}, ${lastResult.targetOrigin.y.toFixed(2)})`
                : ''}
            </p>
            {lastResult.purgedOldBlocks.length > 0 && (
              <p className="text-[9px]">
                Purgé(s) : {lastResult.purgedOldBlocks.join(', ')}
              </p>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={handleDryRun}
            disabled={!isConnected || sourceBlockNames.length === 0 || running}
            className="w-full py-2.5 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 border border-indigo-500/25 text-indigo-600 dark:text-indigo-400 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <Info size={13} /> COMPTER LES OCCURRENCES
          </button>

          <button
            type="button"
            onClick={handleExecuteReplace}
            disabled={!canExecute}
            className="w-full py-3.5 bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-600 hover:to-cyan-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            REMPLACER LE(S) BLOC(S)
          </button>
        </div>
      </section>
    </div>
  );
};

export default BlockReplacePanel;
