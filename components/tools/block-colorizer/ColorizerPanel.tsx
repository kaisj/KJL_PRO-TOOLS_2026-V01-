import React, { useState } from 'react';
import { Check, Palette, WandSparkles } from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';

type ColorMode = 'aci' | 'rgb';

const ACI_SAMPLES = [
  { index: 1, color: '#ff0000' },
  { index: 2, color: '#ffff00' },
  { index: 3, color: '#00ff00' },
  { index: 4, color: '#00ffff' },
  { index: 5, color: '#0000ff' },
  { index: 6, color: '#ff00ff' },
  { index: 7, color: '#ffffff' },
  { index: 8, color: '#7f7f7f' },
  { index: 9, color: '#c0c0c0' },
];

interface ColorizerPanelProps {
  activeFile: string;
  isConnected: boolean;
  targetBlockNames?: string[];
}

const ColorizerPanel: React.FC<ColorizerPanelProps> = ({ activeFile, isConnected, targetBlockNames }) => {
  const [mode, setMode] = useState<ColorMode>('aci');
  const [aci, setAci] = useState(1);
  const [rgb, setRgb] = useState('#ff0000');
  const [isApplying, setIsApplying] = useState(false);
  const [lastResult, setLastResult] = useState<{ applied: number; modifiedEntities: number; skippedXrefs: number } | null>(null);
  const { addToast } = useToast();

  const applyColor = async () => {
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de continuer.', 'error');
      return;
    }

    setIsApplying(true);
    setLastResult(null);
    try {
      const payload = {
        ...(mode === 'aci'
          ? { mode, aci }
          : {
            mode,
            red: Number.parseInt(rgb.slice(1, 3), 16),
            green: Number.parseInt(rgb.slice(3, 5), 16),
            blue: Number.parseInt(rgb.slice(5, 7), 16),
          }),
        expectedDocument: activeFile,
        ...(targetBlockNames ? { names: targetBlockNames } : {}),
      };
      const result = await CADService.colorizeSelectedBlocks(payload);
      if (result?.success !== true || typeof result.applied !== 'number' || typeof result.modifiedEntities !== 'number') {
        throw new Error(result?.error || 'Le bridge n’a pas confirmé la coloration.');
      }

      setLastResult({
        applied: result.applied,
        modifiedEntities: result.modifiedEntities,
        skippedXrefs: result.skippedXrefs || 0,
      });
      addToast(`${result.applied} occurrence(s) recolorée(s) · ${result.modifiedEntities} entité(s) modifiée(s).`, 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addToast(`Coloration impossible : ${message}`, 'error');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-start gap-4">
          <div className="rounded-xl bg-emerald-500/10 p-3 text-emerald-600 dark:text-emerald-400">
            <Palette size={22} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {targetBlockNames ? 'Colorer les types cochés dans Block Counter' : 'Couleur des blocs sélectionnés'}
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Dessin actif : <span className="font-semibold text-slate-700 dark:text-slate-200">{activeFile || 'aucun'}</span>
            </p>
          </div>
        </div>

        <div className="mb-5 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
          {(['aci', 'rgb'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={`rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wide transition-colors ${
                mode === value
                  ? 'bg-emerald-500 text-white shadow-sm dark:text-slate-950'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {value === 'aci' ? 'Palette ACI' : 'Couleur RGB'}
            </button>
          ))}
        </div>

        {mode === 'aci' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {ACI_SAMPLES.map((sample) => (
                <button
                  key={sample.index}
                  type="button"
                  title={`ACI ${sample.index}`}
                  aria-label={`Choisir la couleur ACI ${sample.index}`}
                  onClick={() => setAci(sample.index)}
                  className={`h-10 w-10 rounded-lg border-2 transition-transform hover:scale-105 ${
                    aci === sample.index ? 'border-emerald-500 ring-2 ring-emerald-500/30' : 'border-slate-200 dark:border-slate-700'
                  }`}
                  style={{ backgroundColor: sample.color }}
                />
              ))}
            </div>
            <label className="block max-w-xs text-xs font-semibold text-slate-600 dark:text-slate-300">
              Index ACI (1–255)
              <div className="mt-2 flex items-center gap-3">
                <input
                  type="number"
                  min={1}
                  max={255}
                  value={aci}
                  onChange={(event) => setAci(Number(event.target.value))}
                  className="w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <span className="text-xs text-slate-500 dark:text-slate-400">ACI {aci}</span>
              </div>
            </label>
          </div>
        ) : (
          <label className="inline-flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
            Choisir une couleur RGB
            <input
              type="color"
              value={rgb}
              onChange={(event) => setRgb(event.target.value)}
              className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            <span className="font-mono uppercase">{rgb}</span>
          </label>
        )}

        <div className="mt-7 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={applyColor}
            disabled={
              isApplying
              || !isConnected
              || (targetBlockNames !== undefined && targetBlockNames.length === 0)
              || (mode === 'aci' && (aci < 1 || aci > 255))
            }
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-emerald-500/20 transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-950"
          >
            {isApplying ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : <WandSparkles size={17} />}
            {isApplying
              ? 'Coloration en cours…'
              : targetBlockNames
                ? `Colorer les types cochés (${targetBlockNames.length})`
                : 'Sélectionner et colorer'}
          </button>
          {lastResult && (
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <Check size={16} />
              {lastResult.applied} bloc(s) sélectionné(s) · {lastResult.modifiedEntities} entité(s) recolorée(s)
              {lastResult.skippedXrefs > 0 && ` · ${lastResult.skippedXrefs} XRef ignorée(s)`}
            </span>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
        {targetBlockNames
          ? 'Les occurrences des types cochés dans Block Counter sont retrouvées dans le dessin actif. Leurs définitions et sous-blocs sont recolorés récursivement, donc toutes les occurrences partageant ces définitions peuvent changer.'
          : 'AutoCAD réutilise la sélection active ou vous demande de sélectionner des blocs. Les définitions et sous-blocs sont recolorés récursivement.'}{' '}
        Les XRefs sont ignorées. Utilisez <strong>UNDO</strong> dans AutoCAD pour annuler.
      </div>
    </section>
  );
};

export default ColorizerPanel;
