import React, { useMemo, useState } from 'react';
import { Check, Copy, Database, Download, Search, X } from 'lucide-react';
import type { WorkflowPayload } from '../workflowTypes';

interface WorkflowPortDataInspectorProps {
  open: boolean;
  nodeLabel: string;
  payload: WorkflowPayload | null;
  onClose: () => void;
}

type InspectorTab = 'entities' | 'summary' | 'meta' | 'json';

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `"${s.replace(/"/g, '""')}"`;
}

export const WorkflowPortDataInspector: React.FC<WorkflowPortDataInspectorProps> = ({
  open,
  nodeLabel,
  payload,
  onClose,
}) => {
  const [tab, setTab] = useState<InspectorTab>('entities');
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState(false);

  const entities = payload?.entities || [];
  const summaryRows = payload?.summaryRows || [];
  const handles = payload?.handles || [];
  const blockNames = payload?.blockNames || [];
  const layers = payload?.layers || [];

  const q = filter.trim().toLowerCase();

  const filteredEntities = useMemo(() => {
    if (!q) return entities.slice(0, 300);
    return entities
      .filter((e) =>
        [e.handle, e.entityType, e.layer, e.blockName, e.color, e.linetype]
          .some((v) => String(v ?? '').toLowerCase().includes(q))
      )
      .slice(0, 300);
  }, [entities, q]);

  const summaryCols = useMemo(() => {
    const set = new Set<string>();
    summaryRows.slice(0, 20).forEach((r) => Object.keys(r || {}).forEach((k) => set.add(k)));
    return Array.from(set);
  }, [summaryRows]);

  const filteredSummary = useMemo(() => {
    if (!q) return summaryRows.slice(0, 300);
    return summaryRows
      .filter((r) =>
        Object.values(r || {}).some((v) => String(v ?? '').toLowerCase().includes(q))
      )
      .slice(0, 300);
  }, [summaryRows, q]);

  const rawJson = useMemo(() => {
    if (!payload) return '';
    try {
      return JSON.stringify(payload, null, 2);
    } catch {
      return String(payload);
    }
  }, [payload]);

  if (!open || !payload) return null;

  const handleCopyJson = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(rawJson);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const handleDownloadCsv = () => {
    let headers: string[] = [];
    let rows: unknown[][] = [];
    if (tab === 'summary' && summaryCols.length > 0) {
      headers = summaryCols;
      rows = filteredSummary.map((r) => summaryCols.map((c) => r[c]));
    } else {
      headers = ['handle', 'entityType', 'layer', 'blockName', 'color', 'x', 'y', 'z'];
      rows = filteredEntities.map((e) => [
        e.handle,
        e.entityType ?? '',
        e.layer ?? '',
        e.blockName ?? '',
        e.color ?? '',
        e.x ?? '',
        e.y ?? '',
        e.z ?? '',
      ]);
    }
    const csv = [headers.map(escapeCsvCell).join(';'), ...rows.map((r) => r.map(escapeCsvCell).join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(nodeLabel || 'donnees').toLowerCase().replace(/[^a-z0-9_-]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-[175] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Database size={16} className="text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                Inspecteur de données · {nodeLabel}
              </h3>
              <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                Handles: {handles.length} · Entités: {entities.length} · Tableau: {summaryRows.length} · Blocs: {blockNames.length} · Calques: {layers.length}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-500 flex items-center gap-1"
            >
              <Download size={12} />
              CSV
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 flex items-center gap-1"
            >
              {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
              JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                ['entities', `Entités (${entities.length})`],
                ['summary', `Tableau (${summaryRows.length})`],
                ['meta', `Blocs / Calques`],
                ['json', 'JSON brut'],
              ] as Array<[InspectorTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  tab === id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {(tab === 'entities' || tab === 'summary') && (
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filtrer..."
                className="pl-7 pr-2.5 py-1 w-48 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto p-3">
          {tab === 'entities' && (
            filteredEntities.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">Aucune entité à afficher.</p>
            ) : (
              <table className="w-full text-left border-collapse text-[11px] font-mono">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-2 py-1.5 font-semibold">Handle</th>
                    <th className="px-2 py-1.5 font-semibold">Type</th>
                    <th className="px-2 py-1.5 font-semibold">Calque</th>
                    <th className="px-2 py-1.5 font-semibold">Bloc</th>
                    <th className="px-2 py-1.5 font-semibold">Couleur</th>
                    <th className="px-2 py-1.5 font-semibold">X</th>
                    <th className="px-2 py-1.5 font-semibold">Y</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEntities.map((ent, idx) => (
                    <tr key={`${ent.handle}_${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-2 py-1 text-emerald-600 dark:text-emerald-400">{ent.handle}</td>
                      <td className="px-2 py-1">{ent.entityType || '—'}</td>
                      <td className="px-2 py-1">{ent.layer || '—'}</td>
                      <td className="px-2 py-1">{ent.blockName || '—'}</td>
                      <td className="px-2 py-1">{ent.color || '—'}</td>
                      <td className="px-2 py-1 tabular-nums">{typeof ent.x === 'number' ? ent.x.toFixed(2) : '—'}</td>
                      <td className="px-2 py-1 tabular-nums">{typeof ent.y === 'number' ? ent.y.toFixed(2) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tab === 'summary' && (
            filteredSummary.length === 0 || summaryCols.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">Aucune ligne de tableau à afficher.</p>
            ) : (
              <table className="w-full text-left border-collapse text-[11px] font-mono">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    {summaryCols.map((col) => (
                      <th key={col} className="px-2 py-1.5 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSummary.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      {summaryCols.map((col) => (
                        <td key={col} className="px-2 py-1">
                          {typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tab === 'meta' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Blocs ({blockNames.length})
                </p>
                {blockNames.length === 0 ? (
                  <p className="text-slate-400">Aucun bloc.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {blockNames.slice(0, 120).map((b) => (
                      <span
                        key={b}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[10.5px] text-slate-700 dark:text-slate-300"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Calques ({layers.length})
                </p>
                {layers.length === 0 ? (
                  <p className="text-slate-400">Aucun calque.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {layers.slice(0, 120).map((l, i) => (
                      <span
                        key={String(l.name ?? i)}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[10.5px] text-slate-700 dark:text-slate-300"
                      >
                        {String(l.name ?? l)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'json' && (
            <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-auto max-h-[60vh] whitespace-pre-wrap break-words">
              {rawJson}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
