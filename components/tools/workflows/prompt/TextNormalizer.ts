const COMPOUND_AND_PHRASES: ReadonlyArray<RegExp> = [
  /\bcalques?\s+et\s+metres?\b/gi,
  /\bmetres?\s+et\s+mleaders?\b/gi,
  /\bmleaders?\s+et\s+metres?\b/gi,
  /\baudit\s+et\s+purge\b/gi,
  /\boverkill\s+et\s+purge\b/gi,
  /\bpurge\s+et\s+audit\b/gi,
  /\baudit\s+et\s+corrig\w*\b/gi,
  /\bflatten\s+et\s+join\b/gi,
  /\baplatir\s+et\s+joindre\b/gi,
  /\bnom\s+et\s+type\b/gi,
  /\bcouleur\s+et\s+calque\b/gi,
  /\blongueur\s+et\s+surface\b/gi,
  /\bbilan\s+et\s+synthese\b/gi,
  /\bx\s+et\s+y\b/gi,
  /\bx\s*,\s*y(?:\s*,\s*z|\s+et\s+z)?\b/gi,
  /\bexcel\s*(?:\/|et)\s*csv\b/gi,
];

const CLAUSE_VERBS_RE =
  /\b(?:selectionner|selectionne|selectionnez|select|scanner|scanne|scan|compter|compte|comptez|lire|lister|liste|requete|rechercher|recherche|recherchez|chercher|cherche|cherchez|hercher|trouver|trouve|trouvez|retrouver|retrouve|localiser|localise|localisez|reperer|repere|reperez|search|find|locate|query|qselect|_qselect|_find|_layer|_color|chprop|_chprop|autolisp|lisp|filtrer|filtre|filtrez|garder|boucle|iterer|valider|validation|pause|confirmer|modifier|modifie|modifiez|changer|changez|mettre|passer|affecter|standardiser|normaliser|harmoniser|creer|cree|creez|crees|creent|coloriser|colorer|colorise|colorises|colorisez|colorisent|colorie|colories|coloriez|colorient|colorizer|colorize|colorizez|coloriz|teinter|surligner|surligne|surlignez|surbrillance|encadrer|encadre|encadrez|entourer|entoure|entourez|frame|effacer|supprimer|enlever|retirer|nettoyer|purger|purge|overkill|audit|remplacer|substituer|deplacer|move|copier|copy|dupliquer|miroir|mirror|pivoter|tourner|rotation|echelle|exploser|explose|decomposer|eclater|burst|joindre|join|pedit|aplatir|flatten|decaler|offset|raccorder|fillet|aligner|align|calepiner|calepinage|repartir|distribuer|implanter|renumeroter|numeroter|editer|zoom|zoomer|cadrer|centrer|exporter|export|extraire|generer|genere|generes|generez|generent|inserer|insere|inseres|inserez|inserent|inserons|inseront|ajouter|ajoute|ajoutes|ajoutez|ajoutent|placer|place|places|placez|placent|afficher|affiche|affiches|affichez|affichent|synchroniser|recharger|calculer|geler|degeler|liberer|eteindre|allumer|verrouiller|deverrouiller|isoler|desisoler|fusionner|regenerer|regen|sauvegarder|enregistrer|qsave|controler|verifier|inventorier|lancer|executer|appliquer|bilan|rapport|synthese)\b/;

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

  public stemFrenchToken(token: string): string {
    const t = this.normalize(token);
    if (t.length <= 4) return t;
    return t
      .replace(/(?:ations?|ements?|issements?)$/, '')
      .replace(/(?:eriez|erions|eront|erait|asses|erent|ez|er|es|ee|ees|ent|ant|ons)$/, '')
      .replace(/s$/, '');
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
    const wa = new Set(this.tokenizeWords(a).map((w) => this.stemFrenchToken(w)));
    const wb = new Set(this.tokenizeWords(b).map((w) => this.stemFrenchToken(w)));
    if (wa.size === 0 || wb.size === 0) return 0;
    let intersection = 0;
    for (const w of wa) {
      if (wb.has(w)) intersection++;
    }
    const union = wa.size + wb.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    const dice = (2 * intersection) / (wa.size + wb.size);
    return jaccard * 0.6 + dice * 0.4;
  }

  public fuzzyHasWord(tokens: string[], targets: string[], maxDist = 1): boolean {
    const stemmedTokens = tokens.map((t) => this.stemFrenchToken(t));
    for (let i = 0; i < tokens.length; i++) {
      const rawTok = tokens[i];
      const stemTok = stemmedTokens[i];
      if (rawTok.length < 4) continue;
      for (const target of targets) {
        const normTarget = this.normalize(target);
        const stemTarget = this.stemFrenchToken(normTarget);
        if (rawTok === normTarget || stemTok === stemTarget) return true;
        if (
          Math.abs(rawTok.length - normTarget.length) <= maxDist &&
          this.levenshtein(rawTok, normTarget) <= maxDist
        ) {
          return true;
        }
        if (
          stemTok.length >= 4 &&
          stemTarget.length >= 4 &&
          Math.abs(stemTok.length - stemTarget.length) <= maxDist &&
          this.levenshtein(stemTok, stemTarget) <= maxDist
        ) {
          return true;
        }
      }
    }
    return false;
  }

  public hasAny(hay: string, needles: string[]): boolean {
    return needles.some((n) => hay.includes(n));
  }

  private looksLikeActionClause(clause: string): boolean {
    const norm = this.normalize(clause);
    if (!norm || norm.split(/\s+/).length === 0) return false;
    return CLAUSE_VERBS_RE.test(norm);
  }

  private protectSensitiveTokens(raw: string): string {
    // 1. Protect quoted literals
    let out = raw.replace(/"([^"]*)"|'([^']*)'/g, (m) =>
      m
        .replace(/[;,]/g, '__COMMA__')
        .replace(/->|=>/g, '__ARROW__')
        .replace(/\./g, '__DOT__')
    );

    // 2. Protect RGB triplets like 255, 128, 0 or 255,128,0
    out = out.replace(
      /\b(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\b/g,
      '$1__COMMA__$2__COMMA__$3'
    );

    // 3. Protect decimals & CAD commands (0.5, 1,5, _.EXPLODE)
    out = out.replace(/(\d)[.,](\d)/g, (m, a, b) =>
      m.includes(',') ? `${a}__COMMA__${b}` : `${a}__DOT__${b}`
    );
    out = out.replace(/_\.-?[A-Za-z0-9-]+/g, (m) => m.replace(/\./g, '__DOT__'));

    // 4. Protect known compound domain phrases containing "et" / ","
    for (const re of COMPOUND_AND_PHRASES) {
      out = out.replace(re, (m) =>
        m.replace(/\bet\b/gi, '__AND__').replace(/,/g, '__COMMA__')
      );
    }

    return out;
  }

  private restoreProtectedTokens(seg: string): string {
    return seg
      .replace(/__COMMA__/g, ',')
      .replace(/__ARROW__/g, '->')
      .replace(/__DOT__/g, '.')
      .replace(/__AND__/g, 'et')
      .trim();
  }

  private splitBySmartConjunctions(segment: string): string[] {
    const out: string[] = [];
    const tokens = segment.split(/\s+(\bet\b|\band\b)\s+/i);
    if (tokens.length <= 1) return [segment];

    let buffer = tokens[0] || '';
    for (let i = 1; i < tokens.length; i += 2) {
      const conj = tokens[i];
      const nextChunk = tokens[i + 1] || '';
      if (this.looksLikeActionClause(buffer) && this.looksLikeActionClause(nextChunk)) {
        out.push(buffer.trim());
        buffer = nextChunk;
      } else {
        buffer = `${buffer} ${conj} ${nextChunk}`.trim();
      }
    }
    if (buffer.trim()) out.push(buffer.trim());
    return out;
  }

  public splitPrompt(raw: string): string[] {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return [];

    // Strip leading numbered list prefixes like "1. foo 2. bar" or "1) foo\n2) bar"
    const deNumbered = trimmed.replace(/(?:^|[\n;])\s*\d+[.)]\s+/g, '\n');
    const protectedStr = this.protectSensitiveTokens(deNumbered);

    // Split on explicit pipeline separators and sentence-ending periods
    const coarseParts = protectedStr
      .split(
        /\s*(?:->|=>|→|>>|\||\bet\s+puis\b|\bet\s+ensuite\b|\bpuis\b|\bensuite\b|\bapres\b|\baprès\b|\bfinalement\b|\benfin\b|\bthen\b|\bavant\s+de\b|\bafin\s+de\b|\bpour\s+ensuite\b|[;\n]|(?<!\d)\.(?!\d)|,)+\s*/i
      )
      .filter(Boolean);

    const fineParts: string[] = [];
    for (const part of coarseParts) {
      for (const sub of this.splitBySmartConjunctions(part)) {
        const restored = this.restoreProtectedTokens(sub);
        if (restored) fineParts.push(restored);
      }
    }

    return fineParts.length > 0 ? fineParts : [trimmed];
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
        cur.split(/\s+/).length <= 3 &&
        !this.looksLikeActionClause(cur);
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
          (next.split(/\s+/).length <= 2 && !this.looksLikeActionClause(next)))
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
