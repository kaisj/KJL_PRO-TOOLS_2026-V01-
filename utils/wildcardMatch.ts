/**
 * Utilitaire partagé de recherche avec jokers (wildcards) :
 * - Sans `*` ni `?` : correspondance sous-chaîne classique (ex: "elec" trouve "BLOC_ELEC_01")
 * - `n*`  : commence par "n"
 * - `*n`  : se termine par "n"
 * - `*n*` : contient "n" (équivalent explicite)
 * - `a*b` : commence par "a" et se termine par "b"
 * - `?`   : remplace exactement 1 caractère
 * - Multi-motifs : `*elec*, *vrd*, PT_*` (séparés par `,`, `;`, `|` ou ` ou `)
 */

export interface WildcardMatchOptions {
  caseSensitive?: boolean;
  exactWithoutWildcard?: boolean;
  multiPattern?: boolean;
  allowOrKeyword?: boolean;
}

export function hasWildcards(pattern: string | null | undefined): boolean {
  if (!pattern) return false;
  return pattern.includes('*') || pattern.includes('?');
}

export function splitWildcardPatterns(
  pattern: string | null | undefined,
  options: { multiPattern?: boolean; allowOrKeyword?: boolean } = {}
): string[] {
  const q = (pattern ?? '').trim();
  if (!q) return [];
  const { multiPattern = true, allowOrKeyword = false } = options;
  if (!multiPattern) return [q];

  const splitter = allowOrKeyword ? /\s*(?:[,;|]|\s+(?:ou|or)\s+)\s*/i : /\s*[,;|]\s*/;
  const parts = q
    .split(splitter)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [q];
}

export function buildWildcardRegex(
  pattern: string,
  options: { caseSensitive?: boolean; anchored?: boolean; global?: boolean } = {}
): RegExp {
  const { caseSensitive = false, anchored = true, global = false } = options;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[\\s\\S]*')
    .replace(/\?/g, '[\\s\\S]');
  const source = anchored ? `^${escaped}$` : escaped;
  const flags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}`;
  return new RegExp(source, flags);
}

function matchesSinglePattern(
  target: string,
  q: string,
  caseSensitive: boolean,
  exactWithoutWildcard: boolean
): boolean {
  if (!hasWildcards(q)) {
    if (exactWithoutWildcard) {
      return caseSensitive
        ? target.trim() === q
        : target.trim().toLowerCase() === q.toLowerCase();
    }
    return caseSensitive
      ? target.includes(q)
      : target.toLowerCase().includes(q.toLowerCase());
  }

  return buildWildcardRegex(q, { caseSensitive, anchored: true }).test(target);
}

export function matchesWildcard(
  text: string | null | undefined,
  pattern: string | null | undefined,
  options: WildcardMatchOptions = {}
): boolean {
  const q = (pattern ?? '').trim();
  if (!q) return true;
  if (text == null) return false;

  const target = String(text);
  const {
    caseSensitive = false,
    exactWithoutWildcard = false,
    multiPattern = !exactWithoutWildcard,
    allowOrKeyword = false,
  } = options;

  const tokens = splitWildcardPatterns(q, { multiPattern, allowOrKeyword });
  if (tokens.length === 0) return true;

  return tokens.some((token) =>
    matchesSinglePattern(target, token, caseSensitive, exactWithoutWildcard)
  );
}

export function matchesAnyWildcard(
  candidates: Array<string | null | undefined>,
  pattern: string | null | undefined,
  options: WildcardMatchOptions = {}
): boolean {
  const q = (pattern ?? '').trim();
  if (!q) return true;
  return candidates.some((candidate) => candidate != null && matchesWildcard(candidate, q, options));
}
