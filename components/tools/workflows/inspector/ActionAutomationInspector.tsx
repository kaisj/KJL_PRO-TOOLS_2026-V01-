import { Loader2, Radio } from 'lucide-react';
import React, { useState } from 'react';
import { CADService } from '../../../../bridge';
import BlockNameSelector from '../../BlockNameSelector';
import LayerComboSelector from '../../LayerComboSelector';
import {
  CAD_COMMAND_PRESETS,
  MODAL_COMMAND_WARNINGS,
} from '../workflowTemplates';
import {
  INSPECTOR_INPUT_CLASS,
  parsePgpAliases,
  type InspectorSectionProps,
} from './InspectorShared';

export const ActionAutomationInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
  onUpdateConfig,
  drawingLayers,
  drawingBlocks,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
}) => {
  const [recentCommands, setRecentCommands] = useState<
    Array<{ command: string; document?: string; layer?: string }>
  >([]);
  const [isListeningCommands, setIsListeningCommands] = useState(false);
  const [listenFeedback, setListenFeedback] = useState<string | null>(null);
  const [presetSearch, setPresetSearch] = useState('');

  const handleImportPgp = async (file: File) => {
    try {
      const text = await file.text();
      const aliases = parsePgpAliases(text);
      if (aliases.length === 0) {
        setListenFeedback('Aucun alias PGP détecté dans ce fichier.');
        return;
      }
      onUpdateConfig(node.id, { pgpAliases: aliases, pgpAliasFileName: file.name });
      setListenFeedback(`${aliases.length} alias importés depuis ${file.name}.`);
    } catch {
      setListenFeedback('Impossible de lire le fichier .pgp.');
    }
  };

  const handleListenAutoCAD = async () => {
    setIsListeningCommands(true);
    setListenFeedback(null);
    try {
      const res = await CADService.getRecentCommands();
      const list = Array.isArray(res?.commands) ? res.commands : [];
      setRecentCommands(list);
      if (list.length === 0) {
        setListenFeedback('Aucune commande récente enregistrée dans AutoCAD.');
      }
    } catch {
      setListenFeedback('AutoCAD bridge indisponible ou endpoint non déployé.');
    } finally {
      setIsListeningCommands(false);
    }
  };

  const normalizedBaseCmd = String(cfg.command || '')
    .trim()
    .replace(/^_?\./, '')
    .replace(/^_/, '')
    .toUpperCase();
  const modalWarningAlternative =
    normalizedBaseCmd && !normalizedBaseCmd.startsWith('-')
      ? MODAL_COMMAND_WARNINGS[normalizedBaseCmd]
      : undefined;

  switch (node.type) {
    case 'action_cad_command':
      return (
        <>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-[11px] text-slate-500">
                Recette prête à l&apos;emploi (commande + sous-commandes)
              </label>
              <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="file"
                  accept=".pgp,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportPgp(f);
                    e.currentTarget.value = '';
                  }}
                />
                Importer .pgp
              </label>
            </div>
            {Array.isArray(cfg.pgpAliases) && cfg.pgpAliases.length > 0 && (
              <p className="mb-1 text-[10px] text-slate-400">
                Alias PGP chargés: {cfg.pgpAliases.length}
                {cfg.pgpAliasFileName ? ` (${String(cfg.pgpAliasFileName)})` : ''}
              </p>
            )}
            <input
              value={presetSearch}
              onChange={(e) => setPresetSearch(e.target.value)}
              placeholder="Rechercher (ex: copier, move, MI, -PURGE...)"
              className={`${INSPECTOR_INPUT_CLASS} mb-2`}
            />
            <select
              value={String(cfg.presetId || 'custom')}
              onChange={(e) => {
                const preset = CAD_COMMAND_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  onUpdateConfig(node.id, {
                    presetId: preset.id,
                    command: preset.command,
                    argsText: preset.argsText,
                    selectionMode: preset.selectionMode,
                    outputCaptureMode: preset.outputCaptureMode,
                  });
                } else {
                  setCfg('presetId', 'custom');
                }
              }}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="custom">Commande personnalisée…</option>
              {CAD_COMMAND_PRESETS.filter((p) => {
                const q = presetSearch.trim().toLowerCase();
                if (!q) return true;
                const hay = [
                  p.label,
                  p.command,
                  p.description,
                  p.category || '',
                  ...(p.aliases || []),
                ]
                  .join(' ')
                  .toLowerCase();
                return hay.includes(q);
              }).map((p) => (
                <option key={p.id} value={p.id}>
                  {(p.category ? `[${p.category}] ` : '') + p.label}
                </option>
              ))}
            </select>
            {(() => {
              const activePreset = CAD_COMMAND_PRESETS.find((p) => p.id === cfg.presetId);
              if (!activePreset) return null;
              const riskLabel =
                activePreset.risk === 'destructive'
                  ? 'Destructif'
                  : activePreset.risk === 'interactive'
                    ? 'Interactif'
                    : 'Sûr';
              const riskClass =
                activePreset.risk === 'destructive'
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  : activePreset.risk === 'interactive'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
              return (
                <div className="mt-1.5 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${riskClass}`}>
                      {riskLabel}
                    </span>
                    {activePreset.aliases?.length ? (
                      <span className="text-[10px] text-slate-400">
                        Alias: <span className="font-mono">{activePreset.aliases.join(', ')}</span>
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[10.5px] text-slate-400">{activePreset.description}</p>
                </div>
              );
            })()}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-slate-500">Commande AutoCAD</label>
              <button
                type="button"
                onClick={handleListenAutoCAD}
                disabled={isListeningCommands}
                title="Récupérer les dernières commandes exécutées dans AutoCAD"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
              >
                {isListeningCommands ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Radio size={11} className="text-emerald-500" />
                )}
                Écouter AutoCAD
              </button>
            </div>
            <input
              value={String(cfg.command || '')}
              onChange={(e) =>
                onUpdateConfig(node.id, { presetId: 'custom', command: e.target.value })
              }
              placeholder="Ex: _.EXPLODE, _.-PURGE, _.PEDIT (ou alias: CP, MI, D...)"
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
            {(() => {
              const cmd = String(cfg.command || '')
                .trim()
                .replace(/^\*?_?\.?/, '')
                .toUpperCase();
              const pgp = Array.isArray(cfg.pgpAliases)
                ? (cfg.pgpAliases as Array<{ alias: string; command: string }>)
                : [];
              const matches = pgp.filter((a) => a.alias === cmd || a.command === cmd).slice(0, 6);
              if (matches.length === 0) return null;
              return (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {matches.map((m) => (
                    <button
                      key={`${m.alias}-${m.command}`}
                      type="button"
                      onClick={() =>
                        onUpdateConfig(node.id, { presetId: 'custom', command: `_.${m.command}` })
                      }
                      className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 text-[10px] text-slate-600 dark:text-slate-300"
                      title={`Appliquer ${m.command} (alias ${m.alias})`}
                    >
                      <span className="font-mono">{m.alias}</span> →{' '}
                      <span className="font-mono">{m.command}</span>
                    </button>
                  ))}
                </div>
              );
            })()}
            {modalWarningAlternative && (
              <div className="mt-1.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[10.5px] text-amber-800 dark:text-amber-300 flex items-start justify-between gap-2">
                <span>
                  Cette commande ouvre une fenêtre modale. Préférez{' '}
                  <strong className="font-mono">{modalWarningAlternative}</strong> pour automatiser
                  sans blocage.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig(node.id, {
                      presetId: 'custom',
                      command: modalWarningAlternative,
                    })
                  }
                  className="shrink-0 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-medium hover:bg-amber-700"
                >
                  Utiliser
                </button>
              </div>
            )}
            {listenFeedback && (
              <p className="mt-1 text-[10.5px] text-slate-400">{listenFeedback}</p>
            )}
            {recentCommands.length > 0 && (
              <div className="mt-1.5 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 p-1.5 space-y-1 max-h-28 overflow-y-auto">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-semibold text-slate-500">
                    Commandes récentes AutoCAD
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecentCommands([])}
                    className="text-[10px] text-slate-400 hover:text-slate-600"
                  >
                    Masquer
                  </button>
                </div>
                {recentCommands.slice(0, 10).map((item, idx) => (
                  <button
                    key={`${item.command}-${idx}`}
                    type="button"
                    onClick={() => {
                      onUpdateConfig(node.id, {
                        presetId: 'custom',
                        command: item.command,
                      });
                      setRecentCommands([]);
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-emerald-500/10 text-[11px] font-mono text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{item.command}</span>
                    {item.layer && (
                      <span className="text-[10px] text-slate-400 truncate">{item.layer}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Sous-commandes / arguments (1 ligne = 1 réponse AutoCAD)
            </label>
            <textarea
              rows={5}
              value={String(cfg.argsText || '')}
              onChange={(e) =>
                onUpdateConfig(node.id, { presetId: 'custom', argsText: e.target.value })
              }
              placeholder={'Ex:\nA\n*\nN\n\nOu:\nM\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>'}
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {[
                { label: '<SELECTION>', value: '<SELECTION>' },
                { label: '<ENTER>', value: '<ENTER>' },
                { label: '{{layer}}', value: '{{layer}}' },
                { label: '{{loopItem}}', value: '{{loopItem}}' },
                { label: '{{count}}', value: '{{count}}' },
                { label: '*', value: '*' },
                { label: 'A', value: 'A' },
                { label: 'Y', value: 'Y' },
                { label: 'N', value: 'N' },
              ].map((token) => (
                <button
                  key={token.label}
                  type="button"
                  onClick={() => {
                    const current = String(cfg.argsText || '');
                    const sep = current.length === 0 || current.endsWith('\n') ? '' : '\n';
                    onUpdateConfig(node.id, {
                      presetId: 'custom',
                      argsText: `${current}${sep}${token.value}`,
                    });
                  }}
                  className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-mono text-slate-600 dark:text-slate-300"
                  title={`Ajouter ${token.label}`}
                >
                  {token.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[10px] text-slate-400">
              Composez une commande + sous-commandes : chaque ligne est envoyée dans l&apos;ordre (ex.{' '}
              <code className="font-mono">-PURGE</code> → <code className="font-mono">A</code> →{' '}
              <code className="font-mono">*</code> → <code className="font-mono">N</code>).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Sélection</label>
              <select
                value={String(cfg.selectionMode || 'pickfirst')}
                onChange={(e) => setCfg('selectionMode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="pickfirst">PickFirst (flux amont)</option>
                <option value="none">Aucune présélection</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Capture sortie</label>
              <select
                value={String(cfg.outputCaptureMode || 'created')}
                onChange={(e) => setCfg('outputCaptureMode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="created">Objets créés</option>
                <option value="modified">Objets modifiés</option>
                <option value="merged">Créés + Modifiés</option>
                <option value="upstream">Flux amont intact</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.suppressDialogs !== false}
              onChange={(e) => setCfg('suppressDialogs', e.target.checked)}
            />
            Mode silencieux (FILEDIA=0 / CMDDIA=0)
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(cfg.bringToFront)}
              onChange={(e) => setCfg('bringToFront', e.target.checked)}
            />
            Mettre AutoCAD au premier plan
          </label>
        </>
      );

    case 'action_cad_script':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Script AutoCAD / Expressions AutoLISP (1 par ligne)
            </label>
            <textarea
              rows={6}
              value={String(cfg.scriptText || '')}
              onChange={(e) => setCfg('scriptText', e.target.value)}
              placeholder={'(command "_.-LAYER" "_M" "{{loopItem}}" "")\n_.REGENALL'}
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {['{{loopItem}}', '{{layer}}', '{{count}}', '{{firstHandle}}', '{{activeFile}}'].map(
                (token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => {
                      const current = String(cfg.scriptText || '');
                      setCfg(
                        'scriptText',
                        current
                          ? `${current}${current.endsWith('\n') || current.endsWith(' ') ? '' : ' '}${token}`
                          : token
                      );
                    }}
                    className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10px] font-mono text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {token}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Sélection</label>
              <select
                value={String(cfg.selectionMode || 'pickfirst')}
                onChange={(e) => setCfg('selectionMode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="pickfirst">PickFirst (flux amont)</option>
                <option value="none">Aucune présélection</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Capture sortie</label>
              <select
                value={String(cfg.outputCaptureMode || 'merged')}
                onChange={(e) => setCfg('outputCaptureMode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="merged">Créés + Modifiés</option>
                <option value="created">Objets créés</option>
                <option value="modified">Objets modifiés</option>
                <option value="upstream">Flux amont intact</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.suppressDialogs !== false}
              onChange={(e) => setCfg('suppressDialogs', e.target.checked)}
            />
            Mode silencieux (FILEDIA=0 / CMDDIA=0)
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(cfg.bringToFront)}
              onChange={(e) => setCfg('bringToFront', e.target.checked)}
            />
            Mettre AutoCAD au premier plan
          </label>
        </>
      );

    case 'action_distribute_polyline':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Handle polyligne (vide = 1er objet du flux)
            </label>
            <input
              value={String(cfg.polylineHandle || '')}
              onChange={(e) => setCfg('polylineHandle', e.target.value)}
              placeholder="Laisser vide pour le flux amont"
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Bloc à distribuer</label>
            <BlockNameSelector
              value={String(cfg.blockName || 'PT')}
              onChange={(v) => setCfg('blockName', v)}
              blocks={drawingBlocks}
              onRefresh={onRefreshBlocks}
              isRefreshing={isRefreshingContext}
              inputClassName={INSPECTOR_INPUT_CLASS}
              placeholder="Nom du bloc (ex: PT, LUM)"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Calque des blocs</label>
            <LayerComboSelector
              value={String(cfg.layer || 'KJL_CALEPINAGE')}
              onChange={(v) => setCfg('layer', v)}
              layers={drawingLayers}
              onRefresh={onRefreshLayers}
              isRefreshing={isRefreshingContext}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Mode</label>
              <select
                value={String(cfg.mode || 'fixed_step')}
                onChange={(e) => setCfg('mode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="fixed_step">Pas fixe</option>
                <option value="equal_division">Division égale</option>
                <option value="segment_midpoints">Milieux segments</option>
              </select>
            </div>
            {cfg.mode === 'equal_division' ? (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Nombre</label>
                <input
                  type="number"
                  min={1}
                  value={Number(cfg.count ?? 10)}
                  onChange={(e) => setCfg('count', Number(e.target.value) || 1)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            ) : cfg.mode === 'segment_midpoints' ? (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Échelle bloc</label>
                <input
                  type="number"
                  step="0.1"
                  value={Number(cfg.scale ?? 1)}
                  onChange={(e) => setCfg('scale', Number(e.target.value) || 1)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Pas (m)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0.01}
                  value={Number(cfg.step ?? 5)}
                  onChange={(e) => setCfg('step', Number(e.target.value) || 5)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.alignTangent !== false}
              onChange={(e) => setCfg('alignTangent', e.target.checked)}
            />
            Aligner sur la tangente de la polyligne
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.autoNumber !== false}
              onChange={(e) => setCfg('autoNumber', e.target.checked)}
            />
            Numéroter automatiquement l’attribut
          </label>
          {cfg.autoNumber !== false && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10.5px] text-slate-500 mb-1">Tag</label>
                <input
                  value={String(cfg.attrTag || 'NUM')}
                  onChange={(e) => setCfg('attrTag', e.target.value)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 mb-1">Préfixe</label>
                <input
                  value={String(cfg.numberPrefix || '')}
                  onChange={(e) => setCfg('numberPrefix', e.target.value)}
                  placeholder="P-"
                  className={`${INSPECTOR_INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 mb-1">Début</label>
                <input
                  type="number"
                  value={Number(cfg.startNumber ?? 1)}
                  onChange={(e) => setCfg('startNumber', Number(e.target.value) || 1)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>
          )}
        </>
      );

    case 'action_sync_takeoff_mleaders':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Filtrer un calque (optionnel, supporte * et {'{{loopItem}}'})
            </label>
            <LayerComboSelector
              value={String(cfg.layerName || '')}
              onChange={(v) => setCfg('layerName', v)}
              layers={drawingLayers}
              onRefresh={onRefreshLayers}
              isRefreshing={isRefreshingContext}
              allowCreate={false}
              showNewBadge={false}
              placeholder="Vide = tous les calques"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Facteur d’échelle unité
            </label>
            <input
              type="number"
              step="0.001"
              value={Number(cfg.unitScale ?? 1.0)}
              onChange={(e) => setCfg('unitScale', Number(e.target.value) || 1)}
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.syncMLeaders !== false}
              onChange={(e) => setCfg('syncMLeaders', e.target.checked)}
            />
            Synchroniser les repères MLeader du DWG
          </label>
        </>
      );

    case 'action_edit_attributes':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Mode d’édition</label>
            <select
              value={String(cfg.mode || 'renumber')}
              onChange={(e) => setCfg('mode', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="renumber">Renuméroter séquentiellement</option>
              <option value="set">Définir une valeur fixe</option>
              <option value="prefix_suffix">Ajouter préfixe / suffixe</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Tag d’attribut (vide = 1er attribut trouvé)
            </label>
            <input
              value={String(cfg.attributeTag || '')}
              onChange={(e) => setCfg('attributeTag', e.target.value)}
              placeholder="Ex: NUM, REP, NOM"
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>
          {cfg.mode === 'set' ? (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Nouvelle valeur (supporte {'{{loopItem}}'})
              </label>
              <input
                value={String(cfg.value || '')}
                onChange={(e) => setCfg('value', e.target.value)}
                placeholder="Ex: VALIDÉ"
                className={INSPECTOR_INPUT_CLASS}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Préfixe</label>
                <input
                  value={String(cfg.prefix || '')}
                  onChange={(e) => setCfg('prefix', e.target.value)}
                  placeholder="P-"
                  className={`${INSPECTOR_INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Suffixe</label>
                <input
                  value={String(cfg.suffix || '')}
                  onChange={(e) => setCfg('suffix', e.target.value)}
                  className={`${INSPECTOR_INPUT_CLASS} font-mono`}
                />
              </div>
            </div>
          )}
          {(cfg.mode || 'renumber') === 'renumber' && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10.5px] text-slate-500 mb-1">Départ</label>
                  <input
                    type="number"
                    value={Number(cfg.startNumber ?? 1)}
                    onChange={(e) => setCfg('startNumber', Number(e.target.value) || 1)}
                    className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-slate-500 mb-1">Incrément</label>
                  <input
                    type="number"
                    min={1}
                    value={Number(cfg.step ?? 1)}
                    onChange={(e) => setCfg('step', Number(e.target.value) || 1)}
                    className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-slate-500 mb-1">Zéros</label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={Number(cfg.padDigits ?? 2)}
                    onChange={(e) => setCfg('padDigits', Number(e.target.value) || 1)}
                    className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Tri spatial</label>
                <select
                  value={String(cfg.sortMode || 'left_right')}
                  onChange={(e) => setCfg('sortMode', e.target.value)}
                  className={INSPECTOR_INPUT_CLASS}
                >
                  <option value="left_right">Gauche → Droite</option>
                  <option value="top_bottom">Haut → Bas</option>
                  <option value="none">Ordre du flux</option>
                </select>
              </div>
            </>
          )}
        </>
      );

    default:
      return null;
  }
};
