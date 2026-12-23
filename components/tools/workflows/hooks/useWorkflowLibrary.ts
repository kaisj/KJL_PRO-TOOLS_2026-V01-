import React, { useCallback, useEffect, useState } from 'react';
import { cadContextService } from '../repositories/CadContextService';
import { workflowRepository } from '../repositories/WorkflowRepository';
import type { SaveAsModalState } from '../ui/WorkflowSaveAsModal';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import type { WorkflowDefinition } from '../workflowTypes';

export function downloadJsonBlob(filename: string, jsonText: string): void {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface UseWorkflowLibraryOptions {
  activeFile: string;
  isActive: boolean;
  getCurrentWorkflow: () => WorkflowDefinition;
  onLoadWorkflowReset: (def: WorkflowDefinition) => void;
  onSyncSavedMeta: (saved: WorkflowDefinition) => void;
  onMergeSnippet: (snippet: WorkflowDefinition) => void;
  onTogglePinCurrent: (id: string) => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function useWorkflowLibrary({
  activeFile,
  isActive,
  getCurrentWorkflow,
  onLoadWorkflowReset,
  onSyncSavedMeta,
  onMergeSnippet,
  onTogglePinCurrent,
  addToast,
}: UseWorkflowLibraryOptions) {
  const [savedWorkflows, setSavedWorkflows] = useState<WorkflowDefinition[]>(() =>
    workflowRepository.loadAll()
  );
  const [saveAsModal, setSaveAsModal] = useState<SaveAsModalState | null>(null);

  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [drawingBlocks, setDrawingBlocks] = useState<SelectableBlockItem[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>(['ByLayer', 'ByBlock', 'Continuous']);
  const [isRefreshingContext, setIsRefreshingContext] = useState(false);

  const hydrateContext = useCallback(() => {
    const ctx = cadContextService.hydrateFromCache(activeFile);
    setDrawingLayers(ctx.layers);
    setDrawingBlocks(ctx.blocks);
    setLinetypes(ctx.linetypes);
  }, [activeFile]);

  useEffect(() => {
    if (isActive) hydrateContext();
  }, [isActive, hydrateContext]);

  const isOfflineBridgeError = (err: unknown): boolean => {
    const msg = err instanceof Error ? err.message : String(err);
    return /HTTP\s*503|injoignable|introuvable|d[eé]connect[eé]/i.test(msg);
  };

  const refreshLayersFromCad = useCallback(async () => {
    setIsRefreshingContext(true);
    try {
      const res = await cadContextService.refreshLayersAndLinetypes(activeFile);
      setDrawingLayers(res.layers);
      if (res.linetypes) setLinetypes(res.linetypes);
      addToast(`${res.layers.length} calque(s) actualisé(s).`, 'success');
    } catch (err: unknown) {
      if (isOfflineBridgeError(err)) {
        const ctx = cadContextService.hydrateFromCache(activeFile);
        setDrawingLayers(ctx.layers);
        setLinetypes(ctx.linetypes);
        addToast(
          ctx.layers.length > 0
            ? `AutoCAD hors ligne — ${ctx.layers.length} calque(s) chargé(s) depuis le cache.`
            : 'AutoCAD hors ligne — aucun calque en cache pour ce dessin.',
          'info'
        );
      } else {
        addToast(
          `Actualisation impossible : ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    } finally {
      setIsRefreshingContext(false);
    }
  }, [activeFile, addToast]);

  const refreshBlocksFromCad = useCallback(async () => {
    setIsRefreshingContext(true);
    try {
      const blocks = await cadContextService.refreshBlocks(activeFile);
      setDrawingBlocks(blocks);
      addToast(`${blocks.length} bloc(s) scanné(s).`, 'success');
    } catch (err: unknown) {
      if (isOfflineBridgeError(err)) {
        const ctx = cadContextService.hydrateFromCache(activeFile);
        setDrawingBlocks(ctx.blocks);
        addToast(
          ctx.blocks.length > 0
            ? `AutoCAD hors ligne — ${ctx.blocks.length} bloc(s) chargé(s) depuis le cache.`
            : 'AutoCAD hors ligne — aucun bloc en cache pour ce dessin.',
          'info'
        );
      } else {
        addToast(
          `Scan blocs impossible : ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    } finally {
      setIsRefreshingContext(false);
    }
  }, [activeFile, addToast]);

  const openSaveAsModal = useCallback(
    (sourceDef: WorkflowDefinition = getCurrentWorkflow(), appendCopySuffix = true) => {
      const baseName = sourceDef.name.trim() || 'Nouveau workflow';
      const nextName = appendCopySuffix && !sourceDef.isTemplate ? `${baseName} (copie)` : baseName;
      setSaveAsModal({
        source: workflowRepository.clone(sourceDef),
        name: nextName,
        category: sourceDef.category || 'Personnalisé',
        description: sourceDef.description || '',
        isPinned: Boolean(sourceDef.isPinned ?? true),
      });
    },
    [getCurrentWorkflow]
  );

  const saveCurrentWorkflow = useCallback(() => {
    const current = getCurrentWorkflow();
    if (current.isTemplate) {
      openSaveAsModal(current, false);
      return;
    }
    const { list, saved } = workflowRepository.save(savedWorkflows, current);
    setSavedWorkflows(list);
    onSyncSavedMeta(saved);
    addToast(`Workflow « ${saved.name} » enregistré.`, 'success');
  }, [getCurrentWorkflow, openSaveAsModal, savedWorkflows, onSyncSavedMeta, addToast]);

  const saveGeneratedAsTemplate = useCallback(
    (def: WorkflowDefinition): WorkflowDefinition => {
      const cleanName = def.name.trim() || 'Nouveau workflow';
      const { list, saved } = workflowRepository.saveAs(savedWorkflows, def, {
        name: cleanName,
        category: def.category?.trim() || 'Généré',
        description: def.description?.trim() || '',
        isPinned: true,
      });
      setSavedWorkflows(list);
      onSyncSavedMeta(saved);
      return saved;
    },
    [savedWorkflows, onSyncSavedMeta]
  );

  const confirmSaveAs = useCallback(
    (alsoExportJson = false) => {
      if (!saveAsModal) return;
      const cleanName = saveAsModal.name.trim();
      if (!cleanName) {
        addToast('Donnez un nom au pipeline avant de l’enregistrer.', 'warning');
        return;
      }
      const { list, saved } = workflowRepository.saveAs(savedWorkflows, saveAsModal.source, {
        name: cleanName,
        category: saveAsModal.category,
        description: saveAsModal.description,
        isPinned: saveAsModal.isPinned,
      });
      setSavedWorkflows(list);
      onSyncSavedMeta(saved);
      setSaveAsModal(null);
      addToast(
        `Pipeline « ${cleanName} » enregistré sous votre bibliothèque réutilisable.`,
        'success'
      );
      if (alsoExportJson) {
        downloadJsonBlob(
          `${cleanName.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`,
          workflowRepository.serializeToJson(saved)
        );
      }
    },
    [saveAsModal, savedWorkflows, onSyncSavedMeta, addToast]
  );

  const togglePinSavedWorkflow = useCallback(
    (id: string) => {
      setSavedWorkflows((curr) => workflowRepository.togglePin(curr, id));
      onTogglePinCurrent(id);
    },
    [onTogglePinCurrent]
  );

  const deleteSavedWorkflow = useCallback(
    (id: string) => {
      setSavedWorkflows((curr) => workflowRepository.remove(curr, id));
      addToast('Workflow supprimé.', 'info');
    },
    [addToast]
  );

  const newBlankWorkflow = useCallback(() => {
    onLoadWorkflowReset(workflowRepository.createBlank());
  }, [onLoadWorkflowReset]);

  const exportJson = useCallback(() => {
    const wf = getCurrentWorkflow();
    downloadJsonBlob(
      `${wf.name.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`,
      workflowRepository.serializeToJson(wf)
    );
  }, [getCurrentWorkflow]);

  const importJson = useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = workflowRepository.parseImportedJson(
            String(reader.result || '{}'),
            file.name.replace(/\.json$/i, '')
          );
          onLoadWorkflowReset(imported);
          addToast(`Workflow importé : ${file.name}`, 'success');
        } catch (err: unknown) {
          addToast(
            `Import impossible : ${err instanceof Error ? err.message : String(err)}`,
            'error'
          );
        }
      };
      reader.readAsText(file);
      ev.target.value = '';
    },
    [onLoadWorkflowReset, addToast]
  );

  return {
    savedWorkflows,
    saveAsModal,
    setSaveAsModal,
    drawingLayers,
    drawingBlocks,
    linetypes,
    isRefreshingContext,
    refreshLayersFromCad,
    refreshBlocksFromCad,
    openSaveAsModal,
    saveCurrentWorkflow,
    saveGeneratedAsTemplate,
    confirmSaveAs,
    togglePinSavedWorkflow,
    insertSavedIntoCanvas: onMergeSnippet,
    deleteSavedWorkflow,
    newBlankWorkflow,
    exportJson,
    importJson,
  };
}
