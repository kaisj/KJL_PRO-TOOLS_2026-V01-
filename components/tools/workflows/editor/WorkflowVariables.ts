import type { WorkflowDefinition, WorkflowVariable } from '../workflowTypes';

const VAR_TOKEN_RE = /\$\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}|\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const SINGLE_VAR_RE =
  /^(?:\$\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}|\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\})$/;

export const VALID_VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function extractReferencedVarNames(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const found = new Set<string>();
  VAR_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VAR_TOKEN_RE.exec(value)) !== null) {
    const name = (match[1] || match[2] || '').trim();
    if (name) found.add(name);
  }
  return Array.from(found);
}

export function coerceWorkflowVarValue(variable: WorkflowVariable): string | number | boolean {
  if (variable.type === 'number') {
    const n = Number(variable.value);
    return Number.isFinite(n) ? n : variable.value;
  }
  if (variable.type === 'boolean') {
    const low = variable.value.trim().toLowerCase();
    if (low === 'true' || low === '1' || low === 'oui') return true;
    if (low === 'false' || low === '0' || low === 'non') return false;
  }
  return variable.value;
}

export function resolveTemplateString(
  input: string,
  variables: WorkflowVariable[]
): { resolved: string; used: string[]; missing: string[] } {
  if (!input.includes('${') && !input.includes('{{')) {
    return { resolved: input, used: [], missing: [] };
  }
  const byName = new Map(variables.map((v) => [v.name.toLowerCase(), v]));
  const used = new Set<string>();
  const missing = new Set<string>();

  const resolved = input.replace(VAR_TOKEN_RE, (raw, g1?: string, g2?: string) => {
    const ref = (g1 || g2 || '').trim();
    const hit = byName.get(ref.toLowerCase());
    if (!hit) {
      if (ref) missing.add(ref);
      return raw;
    }
    used.add(hit.name);
    return hit.value;
  });

  return {
    resolved,
    used: Array.from(used),
    missing: Array.from(missing),
  };
}

export function resolveConfigVariables(
  config: Record<string, unknown>,
  variables: WorkflowVariable[]
): { config: Record<string, unknown>; used: string[]; missing: string[] } {
  if (!variables.length || !config) {
    return { config, used: [], missing: [] };
  }
  const byName = new Map(variables.map((v) => [v.name.toLowerCase(), v]));
  const next: Record<string, unknown> = { ...config };
  const used = new Set<string>();
  const missing = new Set<string>();
  let mutated = false;

  for (const [key, val] of Object.entries(config)) {
    if (typeof val !== 'string' || (!val.includes('${') && !val.includes('{{'))) {
      continue;
    }
    const single = val.trim().match(SINGLE_VAR_RE);
    if (single) {
      const ref = (single[1] || single[2] || '').trim();
      const hit = byName.get(ref.toLowerCase());
      if (hit) {
        used.add(hit.name);
        next[key] = coerceWorkflowVarValue(hit);
        mutated = true;
      } else if (ref) {
        missing.add(ref);
      }
      continue;
    }

    const r = resolveTemplateString(val, variables);
    if (r.resolved !== val) {
      next[key] = r.resolved;
      mutated = true;
    }
    r.used.forEach((u) => used.add(u));
    r.missing.forEach((m) => missing.add(m));
  }

  return {
    config: mutated ? next : config,
    used: Array.from(used),
    missing: Array.from(missing),
  };
}

export function countVariableUsages(
  workflow: WorkflowDefinition,
  variables: WorkflowVariable[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const v of variables) counts[v.name.toLowerCase()] = 0;

  for (const node of workflow.nodes || []) {
    const seen = new Set<string>();
    for (const val of Object.values(node.config || {})) {
      for (const ref of extractReferencedVarNames(val)) {
        seen.add(ref.toLowerCase());
      }
    }
    for (const ref of seen) {
      if (ref in counts) counts[ref] += 1;
    }
  }
  return counts;
}
