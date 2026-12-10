/**
 * Utilitaire partagé de recherche avec jokers (wildcards) :
 * - Sans `*` ni `?` : correspondance sous-chaîne classique (ex: "elec" trouve "BLOC_ELEC_01")
 * - `n*`  : commence par "n"
 * - `*n`  : se termine par "n"
 * - `*n*` : contient "n" (équivalent explicite)
 * - `a*b` : commence par "a" et se termine par "b"
 * - `?`   : remplace exactement 1 caractère
 */

export function hasWildcards(pattern: string | null | undefined): boolean {
  if (!pattern) return false;
  return pattern.includes('*') || pattern.includes('?');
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

export function matchesWildcard(
  text: string | null | undefined,
  pattern: string | null | undefined,
  options: { caseSensitive?: boolean; exactWithoutWildcard?: boolean } = {}
): boolean {
  const q = (pattern ?? '').trim();
  if (!q) return true;
  if (text == null) return false;

  const target = String(text);
  const { caseSensitive = false, exactWithoutWildcard = false } = options;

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

export function matchesAnyWildcard(
  candidates: Array<string | null | undefined>,
  pattern: string | null | undefined,
  options: { caseSensitive?: boolean; exactWithoutWildcard?: boolean } = {}
): boolean {
  const q = (pattern ?? '').trim();
  if (!q) return true;
  return candidates.some((candidate) => candidate != null && matchesWildcard(candidate, q, options));
}
