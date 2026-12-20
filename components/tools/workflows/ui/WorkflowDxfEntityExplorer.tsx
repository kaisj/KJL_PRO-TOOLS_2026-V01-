import React, { useMemo, useState } from 'react';
import { Braces, Check, ChevronRight, CircleHelp, Eye, LoaderCircle, PlugZap, Search, X } from 'lucide-react';
import {
  WORKFLOW_DXF_ENTITIES,
  WORKFLOW_DXF_ENTITY_FAMILIES,
  type WorkflowDxfEntityDefinition,
} from '../workflowDxfEntities';

interface DxfEntitySample {
  handle?: string;
  entityType?: string;
  layer?: string;
  color?: string;
  linetype?: string;
  lineweight?: string;
  blockName?: string;
  x?: number;
  y?: number;
  z?: number;
}

export interface DxfEntityQueryResult {
  success?: boolean;
  count?: number;
  totalMatched?: number;
  truncated?: boolean;
  items?: DxfEntitySample[];
}

export interface WorkflowDxfEntityConfig {
  layer: string;
  blockName: string;
  maxResults: number;
}

interface WorkflowDxfEntityExplorerProps {
  isOpen: boolean;
  isConnected: boolean;
  activeFile: string;
  selectedNodeLabel?: string;
  initialConfig?: Partial<WorkflowDxfEntityConfig>;
  onClose: () => void;
  onApply: (entity: WorkflowDxfEntityDefinition, config: WorkflowDxfEntityConfig) => void;
  onInspect: (queryType: string) => Promise<DxfEntityQueryResult>;
}

const ENTITY_FAMILY_FILTERS = ['Toutes', ...WORKFLOW_DXF_ENTITY_FAMILIES] as const;

function displayPoint(sample: DxfEntitySample): string {
  const values = [sample.x, sample.y, sample.z];
  if (values.every((value) => value === undefined || value === null)) return '—';
  return values.map((value) => Number(value || 0).toFixed(3)).join(', ');
}

export const WorkflowDxfEntityExplorer: React.FC<WorkflowDxfEntityExplorerProps> = ({
  isOpen,
  isConnected,
  activeFile,
  selectedNodeLabel,
  initialConfig,
  onClose,
  onApply,
  onInspect,
}) => {
  const [selectedId, setSelectedId] = useState(WORKFLOW_DXF_ENTITIES[0]?.id || '');
  const [familyFilter, setFamilyFilter] = useState<(typeof ENTITY_FAMILY_FILTERS)[number]>('Toutes');
  const [search, setSearch] = useState('');
  const [layer, setLayer] = useState(initialConfig?.layer || '');
  const [blockName, setBlockName] = useState(initialConfig?.blockName || '');
  const [maxResults, setMaxResults] = useState(Number(initialConfig?.maxResults) || 500);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [inspection, setInspection] = useState<DxfEntityQueryResult | null>(null);

  const selectedEntity = WORKFLOW_DXF_ENTITIES.find((entity) => entity.id === selectedId) || WORKFLOW_DXF_ENTITIES[0];
  const visibleEntities = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('fr');
    return WORKFLOW_DXF_ENTITIES.filter((entity) => {
      if (familyFilter !== 'Toutes' && entity.family !== familyFilter) return false;
      if (!term) return true;
      return [entity.label, entity.className, entity.queryType, entity.description, ...entity.dxfNames]
        .join(' ')
        .toLocaleLowerCase('fr')
        .includes(term);
    });
  }, [familyFilter, search]);

  if (!isOpen || !selectedEntity) return null;

  const inspectSelectedType = async () => {
    if (!isConnected) return;
    setIsInspecting(true);
    setInspectError('');
    setInspection(null);
    try {
      const result = await onInspect(selectedEntity.queryType);
      setInspection(result);
    } catch (error) {
      setInspectError(error instanceof Error ? error.message : 'La lecture des entités a échoué.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleApply = () => {
    onApply(selectedEntity, {
      layer: layer.trim(),
      blockName: selectedEntity.family === 'Blocs & attributs' ? blockName.trim() : '',
      maxResults: Math.min(2000, Math.max(10, Number(maxResults) || 500)),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[270] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-dxf-title"
        className="flex max-h-[min(92vh,900px)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl dark:border-slate-700 dark:bg-slate-950"
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
              <Braces size={19} />
            </span>
            <div className="min-w-0">
              <h2 id="workflow-dxf-title" className="text-base font-bold text-slate-900 dark:text-white">
                Bibliothèque d’entités DXF
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {WORKFLOW_DXF_ENTITIES.length} types documentés · inspection et configuration de source
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white">
            <X size={17} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(230px,0.78fr)_minmax(0,1.4fr)]">
          <aside className="flex min-h-0 flex-col border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:border-b-0 lg:border-r">
            <div className="space-y-2.5 border-b border-slate-100 p-3 dark:border-slate-800">
              <label className="relative block">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Rechercher nom, DXF ou classe…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <div className="flex gap-1 overflow-x-auto pb-1">
                {ENTITY_FAMILY_FILTERS.map((family) => (
                  <button
                    key={family}
                    type="button"
                    onClick={() => setFamilyFilter(family)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                      familyFilter === family
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {family}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5">
              {visibleEntities.map((entity) => {
                const isSelected = entity.id === selectedEntity.id;
                return (
                  <button
                    key={entity.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(entity.id);
                      setInspection(null);
                      setInspectError('');
                    }}
                    aria-pressed={isSelected}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all ${
                      isSelected
                        ? 'border-violet-500 bg-violet-50 shadow-sm dark:bg-violet-950/35'
                        : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-950'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{entity.label}</span>
                      <span className="mt-0.5 block truncate font-mono text-[9px] text-slate-400">{entity.dxfNames.join(' / ')}</span>
                    </span>
                    <ChevronRight size={14} className={`shrink-0 ${isSelected ? 'text-violet-600 dark:text-violet-300' : 'text-slate-300'}`} />
                  </button>
                );
              })}
              {visibleEntities.length === 0 && (
                <p className="px-3 py-8 text-center text-xs text-slate-400">Aucune entité ne correspond à cette recherche.</p>
              )}
            </div>
            <div className="border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400 dark:border-slate-800">
              {visibleEntities.length} / {WORKFLOW_DXF_ENTITIES.length} types affichés
            </div>
          </aside>

          <div className="min-h-0 overflow-y-auto p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="inline-flex rounded-full bg-violet-100 px-2.5 py-1 text-[10px] font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  {selectedEntity.family}
                </span>
                <h3 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{selectedEntity.label}</h3>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">{selectedEntity.description}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedEntity.dxfNames.map((name) => (
                  <code key={name} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{name}</code>
                ))}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Géométrie à examiner</h4>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">{selectedEntity.geometry}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {selectedEntity.inspectFields.map((field) => (
                    <span key={field} className="rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{field}</span>
                  ))}
                </div>
              </section>
              <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Correspondance Workflow</h4>
                <dl className="space-y-2 text-[11px]">
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Classe AutoCAD</dt><dd className="font-mono font-semibold text-slate-800 dark:text-slate-100">{selectedEntity.className}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Filtre de requête</dt><dd className="font-mono font-semibold text-violet-700 dark:text-violet-300">{selectedEntity.queryType}</dd></div>
                  <div className="border-t border-slate-100 pt-2 leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">{selectedEntity.configurationTip}</div>
                </dl>
              </section>
            </div>

            <section className="mt-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Échantillon du dessin actif</h4>
                  <p className="mt-0.5 text-[10px] text-slate-400">{activeFile || 'Aucun fichier DWG affiché'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void inspectSelectedType()}
                  disabled={!isConnected || isInspecting}
                  title={!isConnected ? 'Connectez AutoCAD pour inspecter le dessin actif' : 'Lire des exemples de ce type dans le DWG'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 px-3 py-1.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-violet-900 dark:text-violet-300 dark:hover:bg-violet-950/40"
                >
                  {isInspecting ? <LoaderCircle size={13} className="animate-spin" /> : isConnected ? <Eye size={13} /> : <PlugZap size={13} />}
                  {isInspecting ? 'Inspection…' : isConnected ? 'Inspecter le DWG' : 'AutoCAD déconnecté'}
                </button>
              </div>
              {inspection && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {Number(inspection.totalMatched ?? inspection.count ?? inspection.items?.length ?? 0).toLocaleString('fr-FR')} objet(s) trouvé(s)
                    {inspection.truncated ? ' · échantillon limité' : ''}
                  </p>
                  {(inspection.items || []).length > 0 ? (
                    <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full min-w-[560px] text-left text-[10px]">
                        <thead className="sticky top-0 bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                          <tr><th className="px-2 py-1.5">Handle</th><th className="px-2 py-1.5">Type réel</th><th className="px-2 py-1.5">Calque</th><th className="px-2 py-1.5">Couleur</th><th className="px-2 py-1.5">Point d’ancrage X, Y, Z</th></tr>
                        </thead>
                        <tbody>
                          {inspection.items!.slice(0, 12).map((sample, index) => (
                            <tr key={`${sample.handle || 'entity'}-${index}`} className="border-t border-slate-100 dark:border-slate-800">
                              <td className="px-2 py-1.5 font-mono text-violet-700 dark:text-violet-300">{sample.handle || '—'}</td>
                              <td className="px-2 py-1.5 text-slate-700 dark:text-slate-200">{sample.entityType || selectedEntity.className}</td>
                              <td className="max-w-32 truncate px-2 py-1.5 text-slate-600 dark:text-slate-300">{sample.layer || '—'}</td>
                              <td className="px-2 py-1.5 text-slate-600 dark:text-slate-300">{sample.color || '—'}</td>
                              <td className="px-2 py-1.5 font-mono text-slate-500">{displayPoint(sample)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">Aucune entité de ce type dans l’espace objet ou le bridge ne l’expose pas dans ce dessin.</p>
                  )}
                  <p className="text-[9px] text-slate-400">L’aperçu live affiche les propriétés communes renvoyées par le bridge; les propriétés marquées * dans la bibliothèque sont spécifiques à la géométrie.</p>
                </div>
              )}
              {inspectError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{inspectError}</p>}
              {!isConnected && <p className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-400"><CircleHelp size={12} />La bibliothèque reste consultable hors ligne; connectez AutoCAD pour lire les objets du dessin.</p>}
            </section>

            <section className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
                <Check size={13} /> Configuration de la source
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                  Pattern de calque
                  <input value={layer} onChange={(event) => setLayer(event.target.value)} placeholder="Vide = tous · ex. *MUR*" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </label>
                {selectedEntity.family === 'Blocs & attributs' && (
                  <label className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                    Nom de bloc
                    <input value={blockName} onChange={(event) => setBlockName(event.target.value)} placeholder="Vide = tous · ex. *PORTE*" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                  </label>
                )}
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                  Limite d’objets
                  <input type="number" min={10} max={2000} step={10} value={maxResults} onChange={(event) => setMaxResults(Number(event.target.value) || 500)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </label>
              </div>
            </section>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2 text-[10px] text-slate-400">
            <span className="font-mono">DXF → {selectedEntity.queryType}</span>
            {selectedNodeLabel && <><span>·</span><span className="truncate">Cible : {selectedNodeLabel}</span></>}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">Fermer</button>
            <button type="button" onClick={handleApply} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500">
              <Check size={14} /> Appliquer au Workflow Studio
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};
