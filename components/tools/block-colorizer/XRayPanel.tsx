import React, { useState } from 'react';
import { Activity, Compass, Layers3, Radar, RefreshCw } from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';
import type { XRayNode, XRayResult } from './types';

interface XRayPanelProps {
  isConnected: boolean;
}

function calculateStats(root: XRayNode | null): { totalNodes: number; maxDepth: number } {
  if (!root) return { totalNodes: 0, maxDepth: 0 };

  let totalNodes = 1;
  let maxDepth = root.depth;
  const visit = (node: XRayNode) => {
    for (const child of node.children) {
      totalNodes++;
      maxDepth = Math.max(maxDepth, child.depth);
      visit(child);
    }
  };
  visit(root);
  return { totalNodes, maxDepth };
}

const XRayPanel: React.FC<XRayPanelProps> = ({ isConnected }) => {
  const [result, setResult] = useState<XRayResult | null>(null);
  const [selectedNode, setSelectedNode] = useState<XRayNode | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const { addToast } = useToast();
  const root = result?.roots[0] ?? null;
  const { totalNodes, maxDepth } = calculateStats(root);

  const scanSelection = async () => {
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de continuer.', 'error');
      return;
    }

    setIsScanning(true);
    setResult(null);
    setSelectedNode(null);
    try {
      const response = await CADService.scanBlockXRay();
      if (response?.success !== true || !Array.isArray(response.roots) || !response.roots[0]) {
        throw new Error(response?.error || 'Le bridge n’a pas renvoyé la structure du bloc.');
      }
      const scanned = response as XRayResult;
      setResult(scanned);
      setSelectedNode(scanned.roots[0]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addToast(`Analyse X-Ray impossible : ${message}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const renderDescendant = (node: XRayNode, key: string): React.ReactNode => (
    <div key={key} className="relative mt-2 space-y-2 border-l border-cyan-500/20 pl-4">
      <button
        type="button"
        onClick={() => setSelectedNode(node)}
        className={`flex w-full items-center justify-between gap-3 rounded-lg border p-2.5 text-left transition-colors ${
          selectedNode === node
            ? 'border-cyan-500 bg-cyan-500/10'
            : 'border-slate-200 bg-white hover:border-cyan-500/40 dark:border-white/5 dark:bg-slate-900/60'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers3 size={14} className="shrink-0 text-cyan-600 dark:text-cyan-400" />
          <span className="min-w-0">
            <span className="block truncate text-[10px] font-black uppercase tracking-wide text-slate-800 dark:text-slate-100">{node.name}</span>
            <span className="block text-[9px] text-slate-500 dark:text-slate-400">{node.entityCount} entité(s)</span>
          </span>
        </span>
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-1 text-[8px] font-mono text-slate-500 dark:bg-slate-950 dark:text-slate-400">
          Niv. {node.depth}
        </span>
      </button>
      {node.xref && <p className="text-[9px] font-bold text-amber-600 dark:text-amber-400">XRef externe — contenu non parcouru</p>}
      {node.cycle && <p className="text-[9px] font-bold text-rose-600 dark:text-rose-400">Référence cyclique détectée</p>}
      {node.truncated && <p className="text-[9px] font-bold text-amber-600 dark:text-amber-400">Limite d’analyse atteinte</p>}
      {node.children.map((child, index) => renderDescendant(child, `${key}-${index}-${child.name}`))}
    </div>
  );

  return (
    <section className="relative space-y-5">
      {isScanning && (
        <div className="absolute inset-0 z-30 flex min-h-[420px] flex-col items-center justify-center space-y-4 rounded-2xl bg-white/90 backdrop-blur-sm dark:bg-slate-950/90">
          <div className="relative flex h-20 w-20 items-center justify-center">
            <div className="absolute inset-0 rounded-full border-2 border-cyan-500/20" />
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-r-transparent border-t-cyan-500" />
            <Radar size={28} className="animate-pulse text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="text-center">
            <p className="text-xs font-black uppercase tracking-widest text-cyan-700 dark:text-cyan-300">Analyse du modèle AutoCAD…</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sélectionnez un seul bloc dans AutoCAD.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div className="flex items-center justify-between rounded-xl border border-cyan-500/15 bg-white p-4 dark:bg-slate-900/80">
          <div>
            <span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-slate-500">Profondeur maximale</span>
            <span className="font-mono text-2xl font-black text-cyan-700 dark:text-cyan-400">{root ? maxDepth : '—'}</span>
          </div>
          <Layers3 size={28} className="text-cyan-500/20" />
        </div>
        <div className="flex items-center justify-between rounded-xl border border-cyan-500/15 bg-white p-4 dark:bg-slate-900/80">
          <div>
            <span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-slate-500">Nœuds dans l’arborescence</span>
            <span className="font-mono text-2xl font-black text-cyan-700 dark:text-cyan-400">{root ? totalNodes : '—'}</span>
          </div>
          <Activity size={28} className="text-cyan-500/20" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-white/5 dark:bg-slate-900/60">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">Scanner X-Ray AutoCAD connecté</span>
        </div>
        <button
          type="button"
          onClick={scanSelection}
          disabled={isScanning || !isConnected}
          className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-cyan-700 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-cyan-300"
        >
          {isScanning ? <RefreshCw size={13} className="animate-spin" /> : <Radar size={13} />}
          {root ? 'Analyser un autre bloc' : 'Analyser un bloc'}
        </button>
      </div>

      {!root ? (
        <div className="flex min-h-[350px] flex-col items-center justify-center space-y-4 rounded-2xl border border-dashed border-cyan-500/25 bg-white px-6 text-center dark:bg-slate-950/40">
          <Radar size={44} className="text-cyan-500/40" />
          <div className="max-w-sm">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">Aucune arborescence chargée</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Lancez l’analyse puis sélectionnez un seul bloc dans AutoCAD pour explorer ses définitions imbriquées.</p>
          </div>
          <button
            type="button"
            onClick={scanSelection}
            disabled={isScanning || !isConnected}
            className="rounded-xl bg-gradient-to-r from-cyan-600 to-fuchsia-600 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-50"
          >
            Démarrer l’X-Ray
          </button>
        </div>
      ) : (
        <>
          <div className="max-h-[70vh] min-h-[420px] overflow-auto rounded-2xl border border-cyan-500/20 bg-white p-5 dark:bg-slate-950/50">
            <div className="mx-auto w-full max-w-3xl">
              <button
                type="button"
                onClick={() => setSelectedNode(root)}
                className={`mx-auto flex w-full max-w-md items-center justify-between gap-4 rounded-xl border p-4 text-left transition-colors ${
                  selectedNode === root
                    ? 'border-cyan-500 bg-cyan-500/10'
                    : 'border-slate-200 bg-slate-50 hover:border-cyan-500/40 dark:border-white/5 dark:bg-slate-900/80'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
                    <Compass size={19} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">{root.name}</span>
                      <span className="rounded border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 text-[8px] font-extrabold text-cyan-700 dark:text-cyan-300">RACINE</span>
                    </span>
                    <span className="mt-1 block text-[9px] font-mono text-slate-500 dark:text-slate-400">{root.entityCount} entité(s) · niveau 0</span>
                  </span>
                </span>
              </button>

              {root.children.length > 0 && (
                <>
                  <div className="flex flex-col items-center">
                    <div className="h-6 w-0.5 bg-gradient-to-b from-cyan-500 to-fuchsia-500" />
                    <div className="relative h-0.5 w-[85%] bg-cyan-500/30">
                      <span className="absolute left-0 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500" />
                      <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fuchsia-500" />
                      <span className="absolute right-0 top-1/2 h-1.5 w-1.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500" />
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col items-stretch justify-center gap-4 md:flex-row">
                    {root.children.map((child, index) => (
                      <article key={`${index}-${child.name}`} className="flex min-w-0 flex-1 flex-col rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/5 dark:bg-slate-900/40 md:min-w-[220px]">
                        <button
                          type="button"
                          onClick={() => setSelectedNode(child)}
                          className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors ${
                            selectedNode === child
                              ? 'border-cyan-500 bg-cyan-500/10'
                              : 'border-cyan-500/10 bg-white hover:border-cyan-500/40 dark:bg-slate-900/60'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Layers3 size={15} className="shrink-0 text-cyan-600 dark:text-cyan-400" />
                            <span className="min-w-0">
                              <span className="block truncate text-[10px] font-black uppercase tracking-wide text-slate-800 dark:text-slate-100">{child.name}</span>
                              <span className="mt-1 block text-[9px] text-slate-500 dark:text-slate-400">{child.entityCount} entité(s)</span>
                            </span>
                          </span>
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-1 text-[8px] font-mono text-cyan-700 dark:bg-slate-950 dark:text-cyan-300">Niv. 1</span>
                        </button>
                        {child.xref && <p className="mt-2 text-[9px] font-bold text-amber-600 dark:text-amber-400">XRef externe — contenu non parcouru</p>}
                        {child.truncated && <p className="mt-2 text-[9px] font-bold text-amber-600 dark:text-amber-400">Limite d’analyse atteinte</p>}
                        {child.children.length > 0 && (
                          <>
                            <div className="mx-auto my-2 h-4 w-0.5 bg-cyan-500/20" />
                            <div className="flex-1 space-y-2">
                              {child.children.map((descendant, childIndex) => renderDescendant(descendant, `${index}-${childIndex}-${descendant.name}`))}
                            </div>
                          </>
                        )}
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {result.truncated && (
            <p className="rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
              Analyse plafonnée pour préserver AutoCAD : une limite de profondeur ou de nœuds a été atteinte.
            </p>
          )}

          {selectedNode && (
            <div className="grid gap-4 rounded-xl border border-fuchsia-500/20 bg-white p-4 dark:bg-slate-900/70 md:grid-cols-2">
              <div>
                <h4 className="truncate text-sm font-bold text-fuchsia-700 dark:text-fuchsia-300">{selectedNode.name}</h4>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{selectedNode.entityCount} entité(s) directes · niveau {selectedNode.depth}</p>
                <div className="mt-4 space-y-1">
                  {selectedNode.entityTypes.map((item) => (
                    <div key={item.name} className="flex justify-between gap-3 text-xs">
                      <span className="truncate text-slate-600 dark:text-slate-300">{item.name}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-100">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h5 className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Calques principaux</h5>
                <div className="mt-2 space-y-1">
                  {selectedNode.layers.map((item) => (
                    <div key={item.name} className="flex justify-between gap-3 text-xs">
                      <span className="truncate text-slate-600 dark:text-slate-300">{item.name}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-100">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default XRayPanel;
