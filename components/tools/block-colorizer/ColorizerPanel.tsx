import React, { useState } from 'react';
import { Check, Palette, WandSparkles } from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';
import CadColorControl from '../../shared/CadColorControl';

interface ColorizerPanelProps {
  activeFile: string;
  isConnected: boolean;
  targetBlockNames?: string[];
}

const ColorizerPanel: React.FC<ColorizerPanelProps> = ({ activeFile, isConnected, targetBlockNames }) => {
  const [color, setColor] = useState<string>('1');
  const [isApplying, setIsApplying] = useState(false);
  const [lastResult, setLastResult] = useState<{ applied: number; modifiedEntities: number; skippedXrefs: number } | null>(null);
  const { addToast } = useToast();

  const applyColor = async () => {
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de continuer.', 'error');
      return;
    }

    // Determine color mode and payload based on color value
    const isHexColor = /^#[0-9a-f]{6}$/i.test(color);
    const isAciIndex = /^\d+$/.test(color) && Number(color) >= 1 && Number(color) <= 255;
    
    if (!isHexColor && !isAciIndex) {
      addToast('Couleur invalide. Utilisez un index ACI (1-255) ou une couleur RGB (#RRGGBB).', 'error');
      return;
    }

    setIsApplying(true);
    setLastResult(null);
    try {
      let payload:
        | {
            mode: 'rgb';
            red: number;
            green: number;
            blue: number;
            names?: string[];
            expectedDocument?: string;
          }
        | {
            mode: 'aci';
            aci: number;
            names?: string[];
            expectedDocument?: string;
          };
      
      if (isHexColor) {
        // RGB mode
        payload = {
          mode: 'rgb',
          red: Number.parseInt(color.slice(1, 3), 16),
          green: Number.parseInt(color.slice(3, 5), 16),
          blue: Number.parseInt(color.slice(5, 7), 16),
          expectedDocument: activeFile,
          ...(targetBlockNames ? { names: targetBlockNames } : {}),
        };
      } else {
        // ACI mode
        payload = {
          mode: 'aci',
          aci: Number(color),
          expectedDocument: activeFile,
          ...(targetBlockNames ? { names: targetBlockNames } : {}),
        };
      }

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

        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
            Couleur des blocs
          </label>
          <CadColorControl
            value={color}
            onChange={setColor}
            variant="full"
            allowByLayerByBlock={false}
            allowRgb={true}
            title="Choisir une couleur ACI ou RGB pour les blocs"
          />
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={applyColor}
            disabled={
              isApplying
              || !isConnected
              || (targetBlockNames !== undefined && targetBlockNames.length === 0)
              || (!/^#[0-9a-f]{6}$/i.test(color) && (!/^\d+$/.test(color) || Number(color) < 1 || Number(color) > 255))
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
