import React, { useState } from 'react';
import { Flame, Map as MapIcon, RefreshCw } from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';
import type { HeatmapResult } from './types';

interface HeatmapPanelProps {
  isConnected: boolean;
}

const HeatmapPanel: React.FC<HeatmapPanelProps> = ({ isConnected }) => {
  const [result, setResult] = useState<HeatmapResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const { addToast } = useToast();

  const analyzeDrawing = async () => {
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de continuer.', 'error');
      return;
    }

    setIsLoading(true);
    try {
      const response = await CADService.getBlockHeatmap();
      if (response?.success !== true || !Array.isArray(response.cells)) {
        throw new Error(response?.error || 'Le bridge n’a pas renvoyé de données de densité.');
      }
      setResult(response as HeatmapResult);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addToast(`Heatmap impossible : ${message}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const cellCounts = new Map<string, number>(
    (result?.cells ?? []).map((cell): [string, number] => [`${cell.column}:${cell.row}`, cell.count])
  );
  const maxCount = Math.max(1, ...(result?.cells ?? []).map((cell) => cell.count));
  const gridCells = result
    ? Array.from({ length: result.columns * result.rows }, (_, index) => {
        const displayRow = Math.floor(index / result.columns);
        const column = index % result.columns;
        const row = result.rows - displayRow - 1;
        const count = cellCounts.get(`${column}:${row}`) ?? 0;
        const intensity = count / maxCount;
        return { column, row, count, intensity };
      })
    : [];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-fuchsia-500/10 p-3 text-fuchsia-700 dark:text-fuchsia-300"><Flame size={22} /></div>
          <div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100">Densité des insertions</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Répartition réelle des blocs par cellule dans le dessin actif.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={analyzeDrawing}
          disabled={isLoading || !isConnected}
          className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-fuchsia-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading ? <RefreshCw size={15} className="animate-spin" /> : <MapIcon size={15} />}
          {isLoading ? 'Analyse du dessin…' : result ? 'Actualiser la Heatmap' : 'Analyser le dessin'}
        </button>
      </div>

      {result ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Insertions analysées</p>
              <p className="mt-2 text-2xl font-black text-slate-900 dark:text-slate-100">{result.analyzedBlocks.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Cellules occupées</p>
              <p className="mt-2 text-2xl font-black text-slate-900 dark:text-slate-100">{result.cells.length.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Densité max / cellule</p>
              <p className="mt-2 text-2xl font-black text-fuchsia-700 dark:text-fuchsia-300">{maxCount.toLocaleString()}</p>
            </div>
          </div>

          {result.limitReached && (
            <p className="rounded-lg border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
              La limite de sécurité de 100 000 insertions a été atteinte; la carte montre les insertions analysées jusqu’à cette limite.
            </p>
          )}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(240px,0.5fr)]">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Carte de densité du dessin</span>
                <span className="text-[10px] text-slate-500">X {result.bounds.minX.toFixed(2)}–{result.bounds.maxX.toFixed(2)} · Y {result.bounds.minY.toFixed(2)}–{result.bounds.maxY.toFixed(2)}</span>
              </div>
              <div
                className="grid aspect-[16/10] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
                style={{ gridTemplateColumns: `repeat(${result.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${result.rows}, minmax(0, 1fr))` }}
                aria-label="Heatmap de densité des blocs"
              >
                {gridCells.map(({ column, row, count, intensity }) => (
                  <div
                    key={`${column}:${row}`}
                    title={`${count} insertion(s) · cellule ${column + 1}, ${row + 1}`}
                    className={count === 0 ? '' : 'border border-white/10'}
                    style={count === 0 ? undefined : {
                      backgroundColor: `hsl(${240 - intensity * 240} 85% ${56 - intensity * 10}%)`,
                      opacity: 0.35 + intensity * 0.65,
                    }}
                  />
                ))}
              </div>
              <div className="mt-3 flex items-center justify-end gap-2 text-[10px] text-slate-500">
                <span>faible</span>
                <span className="h-2.5 w-28 rounded-full bg-gradient-to-r from-blue-500 via-emerald-400 via-yellow-300 to-red-600" />
                <span>forte</span>
              </div>
            </div>

            <aside className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h4 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Blocs les plus présents</h4>
              <div className="space-y-3">
                {result.topBlocks.map((block, index) => (
                  <div key={block.name}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate font-medium text-slate-700 dark:text-slate-200">{index + 1}. {block.name}</span>
                      <span className="shrink-0 font-mono font-bold text-slate-900 dark:text-white">{block.count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${Math.max(3, (block.count / (result.topBlocks[0]?.count || 1)) * 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                L’intensité représente le nombre d’insertions situées dans chaque cellule; cette analyse ne modifie pas le dessin.
              </p>
            </aside>
          </div>
        </>
      ) : (
        <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <Flame size={38} className="mb-4 text-fuchsia-500/50" />
          <p className="max-w-md text-sm font-semibold text-slate-700 dark:text-slate-200">Calculez une carte à partir des insertions réelles du dessin.</p>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">La Heatmap est agrégée sur une grille spatiale et plafonnée à 100 000 insertions pour préserver la réactivité d’AutoCAD.</p>
        </div>
      )}
    </section>
  );
};

export default HeatmapPanel;
