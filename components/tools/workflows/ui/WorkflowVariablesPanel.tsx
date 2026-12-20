import React, { useMemo, useState } from 'react';
import { Braces, Check, Copy, Plus, Trash2, X } from 'lucide-react';
import {
  countVariableUsages,
  VALID_VAR_NAME_RE,
} from '../editor/WorkflowVariables';
import type { WorkflowDefinition, WorkflowVariable, WorkflowVariableType } from '../workflowTypes';

interface WorkflowVariablesPanelProps {
  open: boolean;
  workflow: WorkflowDefinition;
  onChangeVariables: (next: WorkflowVariable[]) => void;
  onClose: () => void;
}

export const WorkflowVariablesPanel: React.FC<WorkflowVariablesPanelProps> = ({
  open,
  workflow,
  onChangeVariables,
  onClose,
}) => {
  const variables = workflow.variables || [];
  const [name, setName] = useState('');
  const [type, setType] = useState<WorkflowVariableType>('string');
  const [value, setValue] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const usages = useMemo(
    () => countVariableUsages(workflow, variables),
    [workflow, variables]
  );

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!VALID_VAR_NAME_RE.test(cleanName)) {
      setError('Nom invalide (lettres, chiffres, _ ; commence par une lettre).');
      return;
    }
    if (variables.some((v) => v.name.toLowerCase() === cleanName.toLowerCase())) {
      setError(`La variable « ${cleanName} » existe déjà.`);
      return;
    }
    const next: WorkflowVariable = {
      id: `var_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      type,
      value: type === 'boolean' && !value.trim() ? 'true' : value,
      ...(description.trim() ? { description: description.trim() } : {}),
    };
    onChangeVariables([...variables, next]);
    setName('');
    setValue('');
    setDescription('');
    setError(null);
  };

  const handleUpdate = (id: string, patch: Partial<WorkflowVariable>) => {
    onChangeVariables(
      variables.map((v) => (v.id === id ? { ...v, ...patch } : v))
    );
  };

  const handleDelete = (id: string) => {
    onChangeVariables(variables.filter((v) => v.id !== id));
  };

  const handleCopyToken = (v: WorkflowVariable) => {
    const token = `\${${v.name}}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(token);
    }
    setCopiedId(v.id);
    window.setTimeout(() => setCopiedId((curr) => (curr === v.id ? null : curr)), 1200);
  };

  return (
    <div
      className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <Braces size={16} className="text-sky-500" />
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Variables globales du workflow
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Utilisez <code className="font-mono text-sky-600 dark:text-sky-400">${'{NOM}'}</code> ou{' '}
                <code className="font-mono text-sky-600 dark:text-sky-400">{'{{NOM}}'}</code> dans n’importe quel paramètre de nœud.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <form onSubmit={handleAdd} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="Nom (ex: CALQUE_CIBLE)"
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <select
                value={type}
                onChange={(e) => setType(e.target.value as WorkflowVariableType)}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="string">Texte</option>
                <option value="number">Nombre</option>
                <option value="boolean">Booléen</option>
              </select>
              {type === 'boolean' ? (
                <select
                  value={value || 'true'}
                  onChange={(e) => setValue(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              ) : (
                <input
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={type === 'number' ? 'Ex: 100' : 'Ex: STRUCTURE'}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description optionnelle..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors"
              >
                <Plus size={13} />
                Ajouter
              </button>
            </div>
            {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
          </form>

          {variables.length === 0 ? (
            <div className="text-center py-6 text-xs text-slate-400">
              Aucune variable définie. Créez-en une pour paramétrer vos pipelines sans modifier chaque nœud.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {variables.map((v) => {
                const count = usages[v.name.toLowerCase()] || 0;
                return (
                  <div
                    key={v.id}
                    className="p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <button
                      type="button"
                      onClick={() => handleCopyToken(v)}
                      title="Copier le jeton ${...}"
                      className="px-2 py-1 rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-300 font-mono text-[11px] font-semibold flex items-center gap-1 shrink-0 hover:bg-sky-500/20"
                    >
                      {copiedId === v.id ? <Check size={11} /> : <Copy size={11} />}
                      ${'{'}{v.name}{'}'}
                    </button>
                    <select
                      value={v.type}
                      onChange={(e) =>
                        handleUpdate(v.id, { type: e.target.value as WorkflowVariableType })
                      }
                      className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[10.5px] text-slate-600 dark:text-slate-300"
                    >
                      <option value="string">Texte</option>
                      <option value="number">Nb</option>
                      <option value="boolean">Bool</option>
                    </select>
                    <input
                      value={v.value}
                      onChange={(e) => handleUpdate(v.id, { value: e.target.value })}
                      className="flex-1 min-w-[100px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <span
                      title="Nombre de nœuds utilisant cette variable"
                      className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0 px-1.5"
                    >
                      {count}×
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(v.id)}
                      title="Supprimer la variable"
                      className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
