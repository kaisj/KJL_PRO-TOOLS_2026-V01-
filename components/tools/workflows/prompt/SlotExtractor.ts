import { TextNormalizer } from './TextNormalizer';

const COLOR_NAME_TO_ACI: Record<string, string> = {
  rouge: '1',
  red: '1',
  jaune: '2',
  yellow: '2',
  vert: '3',
  verte: '3',
  green: '3',
  cyan: '4',
  bleu: '5',
  bleue: '5',
  blue: '5',
  magenta: '6',
  violet: '6',
  blanc: '7',
  blanche: '7',
  white: '7',
  gris: '8',
  grise: '8',
  gray: '8',
  grey: '8',
  orange: '30',
};

export interface ExtractedSlots {
  quoted: string[];
  patterns: string[];
  colorParam?: string;
  entityTypeParam?: string;
  layerTarget?: string;
  blockTarget?: string;
  transformParams: Record<string, any>;
}

export class SlotExtractor {
  private readonly normalizer: TextNormalizer;

  constructor(normalizer: TextNormalizer = new TextNormalizer()) {
    this.normalizer = normalizer;
  }

  public extractAll(raw: string, norm: string): ExtractedSlots {
    const quoted = this.normalizer.extractQuoted(raw);
    const patterns = this.normalizer.extractPatterns(raw);
    const colorParam = this.extractColor(raw, norm);
    const entityTypeParam = this.extractEntityType(norm);
    const layerTarget = this.extractNamedTarget(raw, 'layer');
    const blockTarget = this.extractNamedTarget(raw, 'block') || quoted[0] || patterns[0];
    const transformParams = this.extractTransformParams(raw, norm);

    return {
      quoted,
      patterns,
      colorParam,
      entityTypeParam,
      layerTarget,
      blockTarget,
      transformParams,
    };
  }

  public extractColor(raw: string, norm: string): string | undefined {
    const hexMatch = raw.match(/#[0-9a-fA-F]{6}\b/);
    if (hexMatch) return hexMatch[0].toUpperCase();

    const rgbMatch = raw.match(/\b(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\b/);
    if (rgbMatch && /rgb|couleur|color/i.test(norm)) {
      return `${rgbMatch[1]},${rgbMatch[2]},${rgbMatch[3]}`;
    }

    const aciExplicit = norm.match(/\b(?:couleur|color|aci)\s*(?:=|:)?\s*(\d{1,3})\b/);
    if (aciExplicit) return aciExplicit[1];

    for (const [name, aci] of Object.entries(COLOR_NAME_TO_ACI)) {
      const re = new RegExp(`\\b${name}\\b`, 'i');
      if (re.test(norm)) return aci;
    }
    return undefined;
  }

  public extractEntityType(norm: string): string | undefined {
    if (/\b(?:polylignes?|pline|lwpolyline)\b/.test(norm)) return 'POLYLINE';
    if (/\b(?:lignes?|line)\b/.test(norm)) return 'LINE';
    if (/\b(?:cercles?|circle)\b/.test(norm)) return 'CIRCLE';
    if (/\b(?:arcs?)\b/.test(norm)) return 'ARC';
    if (/\b(?:textes?|mtext|dbtext)\b/.test(norm)) return 'TEXT';
    if (/\b(?:hachures?|hatch)\b/.test(norm)) return 'HATCH';
    if (/\b(?:cotations?|dimensions?|dim)\b/.test(norm)) return 'DIMENSION';
    if (/\b(?:mleaders?|reperes?)\b/.test(norm)) return 'MLEADER';
    if (/\b(?:blocs?|blocks?)\b/.test(norm)) return 'BLOCK';
    return undefined;
  }

  public extractNamedTarget(raw: string, kind: 'layer' | 'block'): string | undefined {
    const re =
      kind === 'layer'
        ? /(?:sur\s+le\s+calque|vers\s+le\s+calque|dans\s+le\s+calque|sur\s+calque|vers\s+calque|calque|layer)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i
        : /(?:blocs?|blocks?)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i;
    const m = raw.match(re);
    if (!m) return undefined;
    const val = (m[1] || m[2] || m[3] || '').trim();
    const stopWords = new Set([
      'en',
      'et',
      'puis',
      'vers',
      'sur',
      'dans',
      'avec',
      'par',
      'pour',
      'tous',
      'les',
      'du',
      'de',
      'le',
      'la',
    ]);
    if (!val || stopWords.has(val.toLowerCase())) return undefined;
    return val;
  }

  public extractTransformParams(raw: string, norm: string): Record<string, any> {
    const params: Record<string, any> = {};
    const dxMatch = norm.match(/\bdx\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
    const dyMatch = norm.match(/\bdy\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
    const dzMatch = norm.match(/\bdz\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
    if (dxMatch) params.dx = Number(dxMatch[1].replace(',', '.'));
    if (dyMatch) params.dy = Number(dyMatch[1].replace(',', '.'));
    if (dzMatch) params.dz = Number(dzMatch[1].replace(',', '.'));

    const axisXMatch = norm.match(/\bde\s+(-?\d+(?:[.,]\d+)?)\s*(?:en\s*x|sur\s*x)\b/);
    const axisYMatch = norm.match(/\bde\s+(-?\d+(?:[.,]\d+)?)\s*(?:en\s*y|sur\s*y)\b/);
    if (axisXMatch && params.dx === undefined) params.dx = Number(axisXMatch[1].replace(',', '.'));
    if (axisYMatch && params.dy === undefined) params.dy = Number(axisYMatch[1].replace(',', '.'));

    const copiesMatch = norm.match(/\b(\d+)\s*(?:fois|copies?|exemplaires?)\b/);
    if (copiesMatch) params.copyCount = Math.max(1, Number(copiesMatch[1]));

    if (/\bsupprimer\s+(?:la\s+)?source\b|\berase\s*source\b/.test(norm)) {
      params.eraseSource = true;
    }

    const vecMatch = raw.match(
      /(?:vecteur|decalage|deplacement|offset)\s*(?:de|:)?\s*\(?\s*(-?\d+(?:[.,]\d+)?)\s*[,;/ ]\s*(-?\d+(?:[.,]\d+)?)/i
    );
    if (vecMatch && params.dx === undefined && params.dy === undefined) {
      params.dx = Number(vecMatch[1].replace(',', '.'));
      params.dy = Number(vecMatch[2].replace(',', '.'));
    }

    return params;
  }

  public extractDistributePolylineParams(
    norm: string,
    quoted: string[],
    layerTarget?: string
  ): Record<string, any> {
    const stepMatch = norm.match(/(?:tous\s+les|pas\s*(?:de)?|espacement)\s*(\d+(?:[.,]\d+)?)/);
    const countMatch = norm.match(/(?:diviser\s+en|nombre\s*(?:de)?|(\d+)\s+blocs?)\s*(\d+)?/);
    const numInCount = norm.match(/diviser\s+en\s+(\d+)|(\d+)\s*(?:segments?|divisions?|blocs?)/);
    const eqCount = numInCount ? Number(numInCount[1] || numInCount[2]) : undefined;
    return {
      mode: this.normalizer.hasAny(norm, ['milieu', 'midpoint'])
        ? 'segment_midpoints'
        : eqCount
          ? 'equal_division'
          : 'fixed_step',
      step: stepMatch ? Number(stepMatch[1].replace(',', '.')) : 5,
      count: eqCount || (countMatch?.[2] ? Number(countMatch[2]) : 10),
      blockName: quoted[0] || 'PT',
      layer: layerTarget || 'KJL_CALEPINAGE',
    };
  }

  public extractEditAttributesParams(
    raw: string,
    norm: string,
    quoted: string[]
  ): Record<string, any> {
    const startMatch = norm.match(/(?:depart|a partir de|debut|start)\s*(\d+)/);
    const stepMatch = norm.match(/\bpas\s*(?:de)?\s*(\d+)/);
    const prefixMatch = raw.match(
      /(?:prefixe|prefix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i
    );
    const suffixMatch = raw.match(
      /(?:suffixe|suffix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i
    );
    // Preserve exact word-boundary & stop-word guard against "attributs préfixe" -> "S"
    const tagMatch = raw.match(
      /\b(?:tag|attribut)\b\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_]+))/i
    );
    const rawTag = (tagMatch?.[1] || tagMatch?.[2] || tagMatch?.[3] || '').trim();
    const ignoredTagWords = new Set([
      'prefixe',
      'suffixe',
      'depart',
      'valeur',
      'pas',
      'de',
      'du',
      'des',
      'en',
      'sur',
    ]);
    const cleanTag =
      rawTag && !ignoredTagWords.has(this.normalizer.normalize(rawTag))
        ? rawTag.toUpperCase()
        : '';
    const isSet =
      this.normalizer.hasAny(norm, ['fixer valeur', 'valeur attribut', 'definir attribut']) &&
      quoted.length > 0;
    return {
      mode: isSet
        ? 'set'
        : prefixMatch || suffixMatch
          ? this.normalizer.hasAny(norm, ['renumeroter', 'numeroter'])
            ? 'renumber'
            : 'prefix_suffix'
          : 'renumber',
      attributeTag: cleanTag,
      prefix: prefixMatch ? prefixMatch[1] || prefixMatch[2] || prefixMatch[3] || '' : 'P-',
      suffix: suffixMatch ? suffixMatch[1] || suffixMatch[2] || suffixMatch[3] || '' : '',
      value: isSet ? quoted[0] : '',
      startNumber: startMatch ? Number(startMatch[1]) : 1,
      step: stepMatch ? Number(stepMatch[1]) : 1,
    };
  }
}
