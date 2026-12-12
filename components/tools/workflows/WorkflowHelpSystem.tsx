import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  HelpCircle,
  Keyboard,
  MousePointerClick,
  Sparkles,
  X,
} from 'lucide-react';
import {
  HELP_HOTSPOTS,
  HELP_TOUR_STEPS,
  HelpHotspotItem,
} from './workflowHelpData';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

function measureTargetRect(targetId: string): RectBox | null {
  const els = document.querySelectorAll(`[data-wf-help="${targetId}"]`);
  for (const el of Array.from(els)) {
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      return {
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
        right: r.right,
        bottom: r.bottom,
      };
    }
  }
  return null;
}

function computeAnchoredCardPosition(
  rect: RectBox,
  cardWidth: number,
  cardHeight: number,
  preferred: 'bottom' | 'top' | 'left' | 'right' = 'bottom'
): { top: number; left: number; arrowSide: 'top' | 'bottom' | 'left' | 'right' } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const gap = 14;
  const pad = 12;

  const tryOrder: Array<'bottom' | 'top' | 'right' | 'left'> =
    preferred === 'top'
      ? ['top', 'bottom', 'right', 'left']
      : preferred === 'left'
        ? ['left', 'right', 'bottom', 'top']
        : preferred === 'right'
          ? ['right', 'left', 'bottom', 'top']
          : ['bottom', 'top', 'right', 'left'];

  for (const side of tryOrder) {
    if (side === 'bottom' && rect.bottom + gap + cardHeight + pad <= vh) {
      const left = Math.min(
        vw - cardWidth - pad,
        Math.max(pad, rect.left + rect.width / 2 - cardWidth / 2)
      );
      return { top: rect.bottom + gap, left, arrowSide: 'top' };
    }
    if (side === 'top' && rect.top - gap - cardHeight >= pad) {
      const left = Math.min(
        vw - cardWidth - pad,
        Math.max(pad, rect.left + rect.width / 2 - cardWidth / 2)
      );
      return { top: rect.top - gap - cardHeight, left, arrowSide: 'bottom' };
    }
    if (side === 'right' && rect.right + gap + cardWidth + pad <= vw) {
      const top = Math.min(
        vh - cardHeight - pad,
        Math.max(pad, rect.top + rect.height / 2 - cardHeight / 2)
      );
      return { top, left: rect.right + gap, arrowSide: 'left' };
    }
    if (side === 'left' && rect.left - gap - cardWidth >= pad) {
      const top = Math.min(
        vh - cardHeight - pad,
        Math.max(pad, rect.top + rect.height / 2 - cardHeight / 2)
      );
      return { top, left: rect.left - gap - cardWidth, arrowSide: 'right' };
    }
  }

  // Fallback inside viewport near center-bottom of target
  return {
    top: Math.min(vh - cardHeight - pad, Math.max(pad, rect.top + 24)),
    left: Math.min(vw - cardWidth - pad, Math.max(pad, rect.left + 16)),
    arrowSide: 'top',
  };
}

interface WorkflowHelpButtonProps {
  inspectHelpActive: boolean;
  tourActive: boolean;
  onToggleInspectHelp: () => void;
  onStartTour: () => void;
}

export const WorkflowHelpButton: React.FC<WorkflowHelpButtonProps> = ({
  inspectHelpActive,
  tourActive,
  onToggleInspectHelp,
  onStartTour,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setMenuOpen((prev) => !prev);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const isAnyActive = inspectHelpActive || tourActive;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((p) => !p)}
        title="Aide interactive, infobulles en direct et visite guidée (F1)"
        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
          isAnyActive
            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-700 dark:text-slate-200'
        }`}
      >
        <HelpCircle size={14} className={isAnyActive ? 'text-emerald-500' : 'text-slate-500'} />
        <span>Aide</span>
        {inspectHelpActive && (
          <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
            · Bulles
          </span>
        )}
      </button>

      {menuOpen && (
        <div className="absolute right-0 mt-1.5 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Centre d’aide interactif
            </span>
            <span className="text-[10px] font-mono text-slate-400">F1</span>
          </div>

          <div className="p-2 space-y-1">
            {/* Option 1: Interactive Hotspots */}
            <button
              type="button"
              onClick={() => {
                onToggleInspectHelp();
                setMenuOpen(false);
              }}
              className={`w-full p-2.5 rounded-lg text-left flex items-start gap-2.5 transition-colors ${
                inspectHelpActive
                  ? 'bg-emerald-500/10 border border-emerald-500/40'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                <MousePointerClick size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {inspectHelpActive
                      ? 'Désactiver les infobulles écran'
                      : 'Explorer par infobulles en direct'}
                  </span>
                  {inspectHelpActive && (
                    <Check size={13} className="text-emerald-500 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Affiche des balises ? interactives directement sur chaque outil du studio.
                </p>
              </div>
            </button>

            {/* Option 2: Guided Spotlight Tour */}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartTour();
              }}
              className="w-full p-2.5 rounded-lg text-left flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <div className="w-7 h-7 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                <Compass size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">
                  Visite guidée Spotlight (6 étapes)
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Parcours pas-à-pas avec mise en lumière et essai en direct sur le graphe.
                </p>
              </div>
            </button>

            {/* Option 3 pointer + Shortcuts */}
            <button
              type="button"
              onClick={() => setShowShortcuts((p) => !p)}
              className="w-full p-2.5 rounded-lg text-left flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                <Keyboard size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">
                  Gestes du canevas & raccourcis
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Survolez n’importe quel port sur le graphe pour voir son contrat de flux.
                </p>
              </div>
            </button>
          </div>

          {showShortcuts && (
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Panoramique vue</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Glisser fond</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Zoom curseur</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Molette</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Relier deux nœuds</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Glisser port → port</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Chaîner étape</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Bouton + du port</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Couper lien sélectionné</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Suppr / Backspace</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Contrat Entrée / Sortie</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">Survol port ou ?</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface WorkflowHotspotsOverlayProps {
  active: boolean;
  onClose: () => void;
}

export const WorkflowHotspotsOverlay: React.FC<WorkflowHotspotsOverlayProps> = ({
  active,
  onClose,
}) => {
  const [rects, setRects] = useState<Record<string, RectBox>>({});
  const [activeId, setActiveId] = useState<string | null>(HELP_HOTSPOTS[0].id);

  const refreshRects = useCallback(() => {
    const next: Record<string, RectBox> = {};
    for (const item of HELP_HOTSPOTS) {
      const box = measureTargetRect(item.id);
      if (box) next[item.id] = box;
    }
    setRects(next);
  }, []);

  useEffect(() => {
    if (!active) return;
    refreshRects();
    const timer = setInterval(refreshRects, 450);
    const onResize = () => refreshRects();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [active, refreshRects, onClose]);

  const visibleHotspots = useMemo(
    () => HELP_HOTSPOTS.filter((h) => Boolean(rects[h.id])),
    [rects]
  );

  const selectedHotspot: HelpHotspotItem | null = useMemo(() => {
    if (!activeId) return null;
    return visibleHotspots.find((h) => h.id === activeId) || visibleHotspots[0] || null;
  }, [activeId, visibleHotspots]);

  if (!active) return null;

  const targetRect = selectedHotspot ? rects[selectedHotspot.id] : null;
  const cardWidth = 320;
  const cardHeight = 205;
  const pos = targetRect
    ? computeAnchoredCardPosition(
        targetRect,
        cardWidth,
        cardHeight,
        selectedHotspot?.placement || 'bottom'
      )
    : null;

  const handleNextHotspot = () => {
    if (visibleHotspots.length === 0) return;
    const idx = visibleHotspots.findIndex((h) => h.id === selectedHotspot?.id);
    const next = visibleHotspots[(idx + 1) % visibleHotspots.length];
    setActiveId(next.id);
  };

  return (
    <>
      {/* Top floating exit bar */}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 bg-slate-900 dark:bg-slate-800 text-white px-3.5 py-2 rounded-xl shadow-2xl border border-slate-700 flex items-center gap-3 text-xs">
        <Sparkles size={14} className="text-emerald-400 shrink-0" />
        <span>
          Mode infobulles actif · Survolez ou cliquez une balise <span className="font-mono">?</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="px-2 py-0.5 rounded-md bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-slate-200 font-medium whitespace-nowrap"
        >
          Quitter (Échap)
        </button>
      </div>

      {/* Target Highlight Outline */}
      {targetRect && (
        <div
          className="fixed z-40 pointer-events-none rounded-xl border-2 border-emerald-500/80 bg-emerald-500/5 transition-all duration-150"
          style={{
            top: targetRect.top - 3,
            left: targetRect.left - 3,
            width: targetRect.width + 6,
            height: targetRect.height + 6,
          }}
        />
      )}

      {/* Interactive ? Beacons */}
      {visibleHotspots.map((item, idx) => {
        const r = rects[item.id];
        if (!r) return null;
        const isCurrent = selectedHotspot?.id === item.id;
        const beaconLeft = Math.min(window.innerWidth - 28, Math.max(8, r.right - 12));
        const beaconTop = Math.max(8, r.top - 10);

        return (
          <button
            key={item.id}
            type="button"
            onMouseEnter={() => setActiveId(item.id)}
            onClick={() => setActiveId(item.id)}
            title={item.title}
            style={{ top: beaconTop, left: beaconLeft }}
            className={`fixed z-50 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold shadow-md border transition-transform ${
              isCurrent
                ? 'bg-emerald-600 text-white border-white scale-110'
                : 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border-emerald-500 hover:scale-110'
            }`}
          >
            {idx + 1}
          </button>
        );
      })}

      {/* Anchored Articulated Callout Bubble */}
      {selectedHotspot && pos && (
        <div
          style={{ top: pos.top, left: pos.left, width: cardWidth }}
          className="fixed z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                {selectedHotspot.zone}
              </p>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                {selectedHotspot.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X size={13} />
            </button>
          </div>

          <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {selectedHotspot.summary}
          </p>

          {selectedHotspot.gesture && (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 text-[10.5px] font-mono text-slate-700 dark:text-slate-300">
              {selectedHotspot.gesture}
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Conseil CAD : </span>
            {selectedHotspot.cadTip}
          </p>

          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="font-mono tabular-nums text-slate-400">
              {visibleHotspots.findIndex((h) => h.id === selectedHotspot.id) + 1} /{' '}
              {visibleHotspots.length}
            </span>
            <button
              type="button"
              onClick={handleNextHotspot}
              className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline flex items-center gap-1"
            >
              Zone suivante
              <ArrowRight size={12} />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

interface WorkflowSpotlightTourProps {
  active: boolean;
  stepIndex: number;
  onChangeStep: (nextIdx: number) => void;
  onClose: () => void;
  onPrepareStep?: (stepIndex: number) => void;
}

export const WorkflowSpotlightTour: React.FC<WorkflowSpotlightTourProps> = ({
  active,
  stepIndex,
  onChangeStep,
  onClose,
  onPrepareStep,
}) => {
  const [rect, setRect] = useState<RectBox | null>(null);
  const current = HELP_TOUR_STEPS[stepIndex] || HELP_TOUR_STEPS[0];

  const syncRect = useCallback(() => {
    if (!current) return;
    setRect(measureTargetRect(current.targetId));
  }, [current]);

  useEffect(() => {
    if (!active) return;
    onPrepareStep?.(stepIndex);
    const t1 = setTimeout(syncRect, 60);
    const t2 = setTimeout(syncRect, 220);
    const onResize = () => syncRect();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [active, stepIndex, syncRect, onClose, onPrepareStep]);

  if (!active || !current) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pad = 6;
  const hole = rect
    ? {
        top: Math.max(0, rect.top - pad),
        left: Math.max(0, rect.left - pad),
        right: Math.min(vw, rect.right + pad),
        bottom: Math.min(vh, rect.bottom + pad),
      }
    : null;

  const cardWidth = 352;
  const cardHeight = 215;
  const cardPos = rect
    ? computeAnchoredCardPosition(rect, cardWidth, cardHeight, 'bottom')
    : {
        top: vh / 2 - cardHeight / 2,
        left: vw / 2 - cardWidth / 2,
        arrowSide: 'top' as const,
      };

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= HELP_TOUR_STEPS.length - 1;

  return (
    <>
      {/* 4 non-blocking backdrop panels leaving the spotlighted target interactive */}
      {hole ? (
        <>
          <div
            onClick={onClose}
            className="fixed z-40 bg-slate-950/55 transition-all duration-200"
            style={{ top: 0, left: 0, right: 0, height: hole.top }}
          />
          <div
            onClick={onClose}
            className="fixed z-40 bg-slate-950/55 transition-all duration-200"
            style={{ top: hole.bottom, left: 0, right: 0, bottom: 0 }}
          />
          <div
            onClick={onClose}
            className="fixed z-40 bg-slate-950/55 transition-all duration-200"
            style={{
              top: hole.top,
              left: 0,
              width: hole.left,
              height: Math.max(0, hole.bottom - hole.top),
            }}
          />
          <div
            onClick={onClose}
            className="fixed z-40 bg-slate-950/55 transition-all duration-200"
            style={{
              top: hole.top,
              left: hole.right,
              right: 0,
              height: Math.max(0, hole.bottom - hole.top),
            }}
          />
          <div
            className="fixed z-40 pointer-events-none rounded-xl border-2 border-emerald-400 shadow-[0_0_0_4px_rgba(16,185,129,0.2)] transition-all duration-200"
            style={{
              top: hole.top,
              left: hole.left,
              width: Math.max(0, hole.right - hole.left),
              height: Math.max(0, hole.bottom - hole.top),
            }}
          />
        </>
      ) : (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-950/55"
        />
      )}

      {/* Spotlight Instruction Card */}
      <div
        style={{ top: cardPos.top, left: cardPos.left, width: cardWidth }}
        className="fixed z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
            Visite guidée · Étape {stepIndex + 1}/{HELP_TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            title="Fermer la visite guidée"
          >
            <X size={14} />
          </button>
        </div>

        {/* Thin progress track */}
        <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{
              width: `${((stepIndex + 1) / HELP_TOUR_STEPS.length) * 100}%`,
            }}
          />
        </div>

        <div className="space-y-1.5">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
            {current.title}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {current.description}
          </p>
          {current.tryActionLabel && (
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-lg px-2.5 py-1.5">
              {current.tryActionLabel}
            </p>
          )}
        </div>

        <div className="pt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            Passer
          </button>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => onChangeStep(stepIndex - 1)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
              >
                <ArrowLeft size={12} />
                Précédent
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? onClose() : onChangeStep(stepIndex + 1))}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
            >
              {isLast ? 'Terminer' : 'Suivant'}
              {!isLast && <ArrowRight size={12} />}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
