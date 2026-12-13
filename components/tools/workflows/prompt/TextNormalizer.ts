export class TextNormalizer {
  public normalize(input: string): string {
    return String(input || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  public tokenizeWords(input: string): string[] {
    return this.normalize(input)
      .replace(/[^a-z0-9_*?]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  }

  public levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;
    const dp: number[] = Array.from({ length: lb + 1 }, (_, i) => i);
    for (let i = 1; i <= la; i++) {
      let prev = i - 1;
      dp[0] = i;
      for (let j = 1; j <= lb; j++) {
        const tmp = dp[j];
        if (a[i - 1] === b[j - 1]) {
          dp[j] = prev;
        } else {
          dp[j] = Math.min(prev, dp[j - 1], dp[j]) + 1;
        }
        prev = tmp;
      }
    }
    return dp[lb];
  }

  public tokenSimilarity(a: string, b: string): number {
    const wa = new Set(this.tokenizeWords(a));
    const wb = new Set(this.tokenizeWords(b));
    if (wa.size === 0 || wb.size === 0) return 0;
    let intersection = 0;
    for (const w of wa) {
      if (wb.has(w)) intersection++;
    }
    const union = wa.size + wb.size - intersection;
    return union > 0 ? intersection / union : 0;
  }

  public fuzzyHasWord(tokens: string[], targets: string[], maxDist = 1): boolean {
    for (const t of tokens) {
      if (t.length < 4) continue;
      for (const target of targets) {
        if (Math.abs(t.length - target.length) > maxDist) continue;
        if (this.levenshtein(t, target) <= maxDist) return true;
      }
    }
    return false;
  }

  public hasAny(hay: string, needles: string[]): boolean {
    return needles.some((n) => hay.includes(n));
  }

  public splitPrompt(raw: string): string[] {
    const protectedQuotes = raw.replace(/"([^"]*)"|'([^']*)'/g, (m) =>
      m.replace(/[;,]/g, '__COMMA__').replace(/->|=>/g, '__ARROW__')
    );
    const parts = protectedQuotes
      .split(/\s*(?:->|=>|\bpuis\b|\bensuite\b|\bthen\b|;|,|\n)+\s*/i)
      .map((s) => s.replace(/__COMMA__/g, ',').replace(/__ARROW__/g, '->').trim())
      .filter(Boolean);
    return parts.length > 0 ? parts : [raw.trim()].filter(Boolean);
  }

  public extractQuoted(raw: string): string[] {
    const out: string[] = [];
    const re = /"([^"]+)"|'([^']+)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) out.push((m[1] || m[2] || '').trim());
    return out.filter(Boolean);
  }

  public extractPatterns(raw: string): string[] {
    const quoted = this.extractQuoted(raw);
    const tokens = raw
      .split(/\s+/)
      .map((t) => t.trim().replace(/^[("']+|[)"',;]+$/g, ''));
    const starTokens = tokens.filter((t) => /[*?]/.test(t));
    return Array.from(new Set([...quoted, ...starTokens]));
  }

  public mergeSegments(segments: string[]): string[] {
    const merged: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      const cur = segments[i].trim();
      const next = segments[i + 1]?.trim();
      const prev = merged[merged.length - 1];
      const curNorm = this.normalize(cur);
      const onlyPatternOrQuoted =
        (this.extractQuoted(cur).length > 0 || /[*?]/.test(cur)) &&
        cur.split(/\s+/).length <= 3;
      const prevMentionsNameTarget = prev
        ? /\b(bloc|blocs|block|blocks|calque|calques|layer|layers|nom|name)\b/.test(
            this.normalize(prev)
          )
        : false;
      const curIsNameTargetOnly = /^(bloc|blocs|block|blocks|calque|calques|layer|layers)$/.test(
        curNorm
      );

      if (prev && onlyPatternOrQuoted && prevMentionsNameTarget) {
        merged[merged.length - 1] = `${prev} ${cur}`;
        continue;
      }
      if (
        next &&
        curIsNameTargetOnly &&
        (this.extractQuoted(next).length > 0 ||
          /[*?]/.test(next) ||
          next.split(/\s+/).length <= 2)
      ) {
        merged.push(`${cur} ${next}`);
        i++;
        continue;
      }
      merged.push(cur);
    }
    return merged;
  }
}

export const defaultTextNormalizer = new TextNormalizer();
