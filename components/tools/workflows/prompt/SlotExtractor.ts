import { formatCadColorLabel } from '../../../../utils/blockHighlightColors';
import { detectCadEntityType } from '../cadEntities';
import {
  extractPreferredNativeTools,
  type NativeExecutionMode,
  type NativeSearchTool,
} from './CadNativeChainCompiler';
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
  turquoise: '130',
  bleu: '5',
  bleue: '5',
  blue: '5',
  magenta: '6',
  violet: '6',
  violette: '6',
  purple: '6',
  blanc: '7',
  blanche: '7',
  white: '7',
  noir: '7',
  noire: '7',
  black: '7',
  gris: '8',
  grise: '8',
  gray: '8',
  grey: '8',
  argent: '9',
  silver: '9',
  orange: '30',
  marron: '34',
  brun: '34',
  brown: '34',
  or: '50',
  gold: '50',
  rose: '221',
  pink: '221',
  ducalque: 'ByLayer',
  bylayer: 'ByLayer',
  dubloc: 'ByBlock',
  byblock: 'ByBlock',
};

const TARGET_STOP_WORDS = new Set([
  'en',
  'et',
  'puis',
  'ensuite',
  'then',
  'vers',
  'sur',
  'dans',
  'avec',
  'par',
  'pour',
  'tous',
  'toutes',
  'du',
  'de',
  'des',
  'le',
  'la',
  'les',
  'un',
  'une',
  'rouge',
  'vert',
  'verte',
  'bleu',
  'bleue',
  'jaune',
  'orange',
  'blanc',
  'gris',
  'cyan',
  'magenta',
  'coloriser',
  'colorer',
  'colorize',
  'colorizer',
  'chercher',
  'hercher',
  'rechercher',
  'trouver',
  'localiser',
  'reperer',
  'encadrer',
  'entourer',
  'filtrer',
  'exporter',
  'modifier',
  'zoom',
  'exactement',
  'contenant',
  'contient',
  'via',
  'mode',
  'natif',
  'native',
  'lisp',
  'autolisp',
  'qselect',
  '_qselect',
  'find',
  '_find',
  '_layer',
  '_color',
  'chprop',
  '_chprop',
  'ssget',
]);

export interface SlotExtractionContext {
  availableLayers?: string[];
  availableBlocks?: string[];
}

export interface ExtractedSlots {
  quoted: string[];
  patterns: string[];
  colorParam?: string;
  colorLabel?: string;
  entityTypeParam?: string;
  layerTarget?: string;
  sourceLayerTarget?: string;
  destinationLayerTarget?: string;
  blockTarget?: string;
  selectSource?: 'all' | 'current_view' | 'current_selection' | 'zone' | 'manual';
  minBlockCount?: number;
  maxResults?: number;
  transformParams: Record<string, unknown>;
  exportParams: {
    format: 'xlsx' | 'csv';
    exportProfile: 'auto' | 'coordinates' | 'quantities';
    groupBy: '' | 'blockName' | 'layer';
    onlyBlocks?: boolean;
  };
  highlightParams: {
    paddingPercent?: number;
    transparency?: number;
  };
}

export class SlotExtractor {
  private readonly normalizer: TextNormalizer;

  constructor(normalizer: TextNormalizer = new TextNormalizer()) {
    this.normalizer = normalizer;
  }

  public resolveKnownCandidate(
    candidate: string | undefined,
    availableList?: string[]
  ): string | undefined {
    const clean = (candidate || '').trim();
    if (!clean) return undefined;
    if (!availableList || availableList.length === 0 || /[*?]/.test(clean)) {
      return clean;
    }

    const normCand = this.normalizer.normalize(clean);
    // 1. Exact case/accent-insensitive match
    const exact = availableList.find((item) => this.normalizer.normalize(item) === normCand);
    if (exact) return exact;

    // 2. Prefix match if unique and reasonably specific
    if (normCand.length >= 3) {
      const prefixMatches = availableList.filter((item) =>
        this.normalizer.normalize(item).startsWith(normCand)
      );
      if (prefixMatches.length === 1) return prefixMatches[0];
    }
    return clean;
  }

  private findKnownNameInText(normText: string, availableList?: string[]): string | undefined {
    if (!availableList || availableList.length === 0) return undefined;
    const words = new Set(this.normalizer.tokenizeWords(normText));
    let bestMatch: { name: string; len: number } | null = null;
    for (const item of availableList) {
      const itemNorm = this.normalizer.normalize(item);
      if (itemNorm.length < 2) continue;
      if (words.has(itemNorm) || normText.includes(` ${itemNorm} `)) {
        if (!bestMatch || itemNorm.length > bestMatch.len) {
          bestMatch = { name: item, len: itemNorm.length };
        }
      }
    }
    return bestMatch?.name;
  }

  public extractAll(
    raw: string,
    norm: string,
    context: SlotExtractionContext = {}
  ): ExtractedSlots {
    const quoted = this.normalizer.extractQuoted(raw);
    const patterns = this.normalizer.extractPatterns(raw);
    const colorParam = this.extractColor(raw, norm);
    const colorLabel = colorParam ? formatCadColorLabel(colorParam) : undefined;
    const entityTypeParam = this.extractEntityType(norm);

    const { sourceLayerTarget, destinationLayerTarget, primaryLayer } =
      this.extractLayerTargets(raw, context.availableLayers);

    const explicitBlock = this.extractNamedTarget(raw, 'block', context.availableBlocks);
    const matchedKnownBlock =
      explicitBlock ||
      this.findKnownNameInText(norm, context.availableBlocks) ||
      this.resolveKnownCandidate(quoted[0] || patterns[0], context.availableBlocks);

    const selectSource = this.extractSelectSource(norm);
    const minBlockCount = this.extractMinBlockCount(norm);
    const maxResults = this.extractMaxResults(norm);
    const transformParams = this.extractTransformParams(raw, norm);
    const exportParams = this.extractExportParams(norm);
    const highlightParams = this.extractHighlightParams(norm);

    return {
      quoted,
      patterns,
      colorParam,
      colorLabel,
      entityTypeParam,
      layerTarget: primaryLayer,
      sourceLayerTarget,
      destinationLayerTarget,
      blockTarget: matchedKnownBlock,
      selectSource,
      minBlockCount,
      maxResults,
      transformParams,
      exportParams,
      highlightParams,
    };
  }

  public extractColor(raw: string, norm: string): string | undefined {
    const hexMatch = raw.match(/#[0-9a-fA-F]{6}\b/);
    if (hexMatch) return hexMatch[0].toUpperCase();

    const rgbMatch = raw.match(/\b(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\b/);
    if (rgbMatch && /\b(?:rgb|couleur|color|teinte)\b/i.test(norm)) {
      const r = Math.min(255, Number(rgbMatch[1]));
      const g = Math.min(255, Number(rgbMatch[2]));
      const b = Math.min(255, Number(rgbMatch[3]));
      const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
      return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    }

    const aciExplicit = norm.match(/\b(?:couleur|color|aci)\s*(?:=|:)?\s*(\d{1,3})\b/);
    if (aciExplicit) {
      const idx = Number(aciExplicit[1]);
      if (idx >= 1 && idx <= 255) return String(idx);
    }

    for (const [name, aci] of Object.entries(COLOR_NAME_TO_ACI)) {
      const re = new RegExp(`\\b${name}\\b`, 'i');
      if (re.test(norm)) return aci;
    }
    return undefined;
  }

  public extractEntityType(norm: string): string | undefined {
    const detected = detectCadEntityType(norm);
    return detected ? detected.value : undefined;
  }

  public extractSelectSource(
    norm: string
  ): 'all' | 'current_view' | 'current_selection' | 'zone' | 'manual' | undefined {
    if (/\b(?:vue\s+courante|vue\s+actuelle|current\s+view|ecran|visible)\b/.test(norm)) {
      return 'current_view';
    }
    if (
      /\b(?:selection\s+courante|selection\s+actuelle|current\s+selection|ma\s+selection|deja\s+selectionne\w*)\b/.test(
        norm
      )
    ) {
      return 'current_selection';
    }
    if (/\b(?:tout\s+le\s+dessin|dessin\s+entier|entire\s+drawing|toutes\s+les\s+entites)\b/.test(norm)) {
      return 'all';
    }
    if (/\b(?:dans\s+(?:la\s+)?zone|par\s+zone|fenetre)\b/.test(norm)) {
      return 'zone';
    }
    return undefined;
  }

  public extractLayerTargets(
    raw: string,
    availableLayers?: string[]
  ): {
    sourceLayerTarget?: string;
    destinationLayerTarget?: string;
    primaryLayer?: string;
  } {
    const srcMatch = raw.match(
      /(?:du\s+calque|de\s+calque|depuis\s+le\s+calque|dans\s+le\s+calque|dans\s+calque|from\s+layer)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i
    );
    const destMatch = raw.match(
      /(?:sur\s+le\s+calque|vers\s+le\s+calque|au\s+calque|sur\s+calque|vers\s+calque|to\s+layer|onto\s+layer)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i
    );

    const cleanVal = (m: RegExpMatchArray | null): string | undefined => {
      if (!m) return undefined;
      const val = (m[1] || m[2] || m[3] || '').trim();
      if (!val || TARGET_STOP_WORDS.has(this.normalizer.normalize(val))) return undefined;
      return this.resolveKnownCandidate(val, availableLayers);
    };

    const sourceLayerTarget = cleanVal(srcMatch);
    const destinationLayerTarget = cleanVal(destMatch);
    const fallbackGeneric = this.extractNamedTarget(raw, 'layer', availableLayers);
    const matchedKnownLayer = this.findKnownNameInText(
      this.normalizer.normalize(raw),
      availableLayers
    );

    return {
      sourceLayerTarget,
      destinationLayerTarget,
      primaryLayer:
        destinationLayerTarget ||
        sourceLayerTarget ||
        fallbackGeneric ||
        matchedKnownLayer,
    };
  }

  public extractNamedTarget(
    raw: string,
    kind: 'layer' | 'block',
    availableList?: string[]
  ): string | undefined {
    const re =
      kind === 'layer'
        ? /\b(?:sur\s+le\s+calque|vers\s+le\s+calque|dans\s+le\s+calque|du\s+calque|de\s+calque|au\s+calque|sur\s+calque|vers\s+calque|calques?|layers?)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i
        : /\b(?:des\s+blocs|du\s+bloc|les\s+blocs|le\s+bloc|blocs?|blocks?)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i;
    const m = raw.match(re);
    if (!m) return undefined;
    const rawVal = (m[1] || m[2] || m[3] || '').trim();
    if (!rawVal) return undefined;

    // Trim trailing stop words if "ou ..." captured something trailing
    const parts = rawVal
      .split(/\s+ou\s+/i)
      .map((p) => p.trim())
      .filter((p) => p && !TARGET_STOP_WORDS.has(this.normalizer.normalize(p)));

    if (parts.length === 0) return undefined;
    const cleaned = parts
      .map((p) => this.resolveKnownCandidate(p, availableList) || p)
      .join(' ou ');
    return cleaned || undefined;
  }

  public extractMinBlockCount(norm: string): number | undefined {
    const m = norm.match(
      /\b(?:au\s+moins|plus\s+de|min(?:imum)?|>=?)\s*(\d+)\s*(?:blocs?|occurrences?|elements?|unites?)?\b/
    );
    if (!m) return undefined;
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 1 ? n : undefined;
  }

  public extractMaxResults(norm: string): number | undefined {
    const m = norm.match(/\b(?:max(?:imum)?|limite)\s*(?:a|de|:|=)?\s*(\d+)\b/);
    if (!m) return undefined;
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 1 ? Math.min(10000, n) : undefined;
  }

  public extractExportParams(norm: string): ExtractedSlots['exportParams'] {
    const format: 'xlsx' | 'csv' = /\bcsv\b/.test(norm) ? 'csv' : 'xlsx';
    const isCoords = /\b(?:coordonn\w*|x\s*y|xyz|point(?:s)?\s+d'?insertion|points?)\b/.test(norm);
    const isQuantities = /\b(?:quantitatif|quantites?|recapitulatif|comptage|nomenclature|tableau\s+blocs)\b/.test(
      norm
    );
    const exportProfile: 'auto' | 'coordinates' | 'quantities' = isCoords
      ? 'coordinates'
      : isQuantities
        ? 'quantities'
        : 'auto';

    let groupBy: '' | 'blockName' | 'layer' = '';
    if (/\b(?:par\s+bloc|grouper?\s+par\s+bloc|regrouper?\s+par\s+bloc)\b/.test(norm)) {
      groupBy = 'blockName';
    } else if (/\b(?:par\s+calque|grouper?\s+par\s+calque|regrouper?\s+par\s+calque)\b/.test(norm)) {
      groupBy = 'layer';
    }

    const onlyBlocks =
      isCoords || /\b(?:blocs?\s+uniquement|seulement\s+blocs|des\s+blocs)\b/.test(norm);

    return {
      format,
      exportProfile,
      groupBy,
      onlyBlocks: onlyBlocks || undefined,
    };
  }

  public extractHighlightParams(norm: string): {
    paddingPercent?: number;
    transparency?: number;
  } {
    const padMatch = norm.match(/\b(?:marge|padding)\s*(?:de|:|=)?\s*(\d{1,3})\s*%?/);
    const transpMatch = norm.match(/\b(?:transparence|opacite)\s*(?:de|:|=)?\s*(\d{1,3})\s*%?/);
    return {
      paddingPercent: padMatch ? Math.min(200, Number(padMatch[1])) : undefined,
      transparency: transpMatch ? Math.min(95, Number(transpMatch[1])) : undefined,
    };
  }

  public extractTransformParams(raw: string, norm: string): Record<string, unknown> {
    const params: Record<string, unknown> = {};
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
      /(?:vecteur|d[eé]calage|d[eé]placement|offset)\s*(?:de|:)?\s*\(?\s*(-?\d+(?:[.,]\d+)?)\s*[,;/ ]\s*(-?\d+(?:[.,]\d+)?)/i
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
    layerTarget?: string,
    blockTarget?: string
  ): Record<string, unknown> {
    const stepMatch = norm.match(
      /(?:tous\s+les|chaque|pas\s*(?:de)?|espacement\s*(?:de)?)\s*(\d+(?:[.,]\d+)?)\s*(?:m|cm|mm)?/
    );
    const numInCount = norm.match(/diviser\s+en\s+(\d+)|(\d+)\s*(?:segments?|divisions?|blocs?)/);
    const eqCount = numInCount ? Number(numInCount[1] || numInCount[2]) : undefined;
    const isMidpoint = this.normalizer.hasAny(norm, ['milieu', 'milieux', 'midpoint']);
    return {
      mode: isMidpoint
        ? 'segment_midpoints'
        : eqCount
          ? 'equal_division'
          : 'fixed_step',
      step: stepMatch ? Number(stepMatch[1].replace(',', '.')) : 5,
      count: eqCount || 10,
      blockName: blockTarget || quoted[0] || 'PT',
      layer: layerTarget || 'KJL_CALEPINAGE',
    };
  }

  public extractEditAttributesParams(
    raw: string,
    norm: string,
    quoted: string[]
  ): Record<string, unknown> {
    const startMatch = norm.match(/(?:depart|a partir de|debut|start)\s*(\d+)/);
    const stepMatch = norm.match(/\bpas\s*(?:de)?\s*(\d+)/);
    const padMatch = norm.match(/\bsur\s+(\d+)\s*chiffres?\b/);
    const prefixMatch = raw.match(
      /(?:pr[eé]fixe|prefix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i
    );
    const suffixMatch = raw.match(
      /(?:suffixe|suffix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i
    );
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
      'gauche',
      'haut',
    ]);
    const cleanTag =
      rawTag && !ignoredTagWords.has(this.normalizer.normalize(rawTag))
        ? rawTag.toUpperCase()
        : '';
    const isSet =
      this.normalizer.hasAny(norm, ['fixer valeur', 'valeur attribut', 'definir attribut']) &&
      quoted.length > 0;
    const sortMode = /\bhaut\s*(?:en|a|vers)\s*bas\b|\btop\s*bottom\b/.test(norm)
      ? 'top_bottom'
      : 'left_right';
    return {
      mode: isSet
        ? 'set'
        : prefixMatch || suffixMatch
          ? this.normalizer.hasAny(norm, ['renumeroter', 'numeroter'])
            ? 'renumber'
            : 'prefix_suffix'
          : 'renumber',
      attributeTag: cleanTag,
      prefix: prefixMatch ? prefixMatch[1] || prefixMatch[2] || prefixMatch[3] || '' : '',
      suffix: suffixMatch ? suffixMatch[1] || suffixMatch[2] || suffixMatch[3] || '' : '',
      value: isSet ? quoted[0] : '',
      startNumber: startMatch ? Number(startMatch[1]) : 1,
      step: stepMatch ? Number(stepMatch[1]) : 1,
      ...(padMatch ? { padDigits: Math.min(6, Math.max(1, Number(padMatch[1]))) } : {}),
      sortMode,
    };
  }

  public extractCadTableParams(
    raw: string,
    norm: string,
    layerTarget?: string
  ): Record<string, unknown> {
    const params: Record<string, unknown> = {};
    if (layerTarget) params.layer = layerTarget;

    const wantsCoordinates =
      /\btableau\b\s+(?:de\s+|des\s+|avec\s+|contenant\s+)?(?:les\s+)?coordonn\w*/.test(norm) ||
      /\bcoordonn\w*\s+(?:des?|pour\s+les?)\s+(?:blocs?|entites?|objets?|points?)\b/.test(norm) ||
      /\b(?:tableau|colonnes?)\b[^.;,]{0,30}\b(?:x\s*\/\s*y\s*\/\s*z|xyz)\b/.test(norm);
    if (wantsCoordinates) {
      params.contentMode = 'coordinates';
      params.title = 'TABLEAU DES COORDONNÉES';
      params.headerName = 'N°';
      params.headerCount = 'X';
      params.headerType = 'Y / Z';
    }

    const xyNamed = raw.match(
      /\bx\s*(?:=|:)\s*(-?\d+(?:[.,]\d+)?)\s*[,;/ ]+\s*y\s*(?:=|:)\s*(-?\d+(?:[.,]\d+)?)(?:\s*[,;/ ]+\s*z\s*(?:=|:)\s*(-?\d+(?:[.,]\d+)?))?/i
    );
    const xyTuple = norm.match(
      /(?:^|\s)(?:a|en|aux?\s+coordonnees?|coordonnees?|position)\s*\(?\s*(-?\d+(?:[.,]\d+)?)\s*[,;/ ]\s*(-?\d+(?:[.,]\d+)?)(?:\s*[,;/ ]\s*(-?\d+(?:[.,]\d+)?))?\s*\)?/i
    );
    const coordMatch = xyNamed || xyTuple;
    if (coordMatch) {
      const x = Number(coordMatch[1].replace(',', '.'));
      const y = Number(coordMatch[2].replace(',', '.'));
      const z = coordMatch[3] !== undefined ? Number(coordMatch[3].replace(',', '.')) : 0;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        params.placementMode = 'coordinates';
        params.insertX = x;
        params.insertY = y;
        params.insertZ = Number.isFinite(z) ? z : 0;
      }
    } else if (
      this.normalizer.hasAny(norm, [
        'sans cliquer',
        'centre vue',
        'centre de vue',
        'centre de la vue',
        'vue active',
        'automatique',
      ])
    ) {
      params.placementMode = 'view_center';
    } else {
      params.placementMode = 'interactive';
    }

    if (this.normalizer.hasAny(norm, ['zoom', 'zoomer', 'cadrer'])) {
      params.zoomAfterInsert = true;
    }

    return params;
  }

  public extractSearchParams(
    raw: string,
    norm: string,
    slots: ExtractedSlots,
    context: SlotExtractionContext = {}
  ): {
    query: string;
    searchTarget:
      | 'all'
      | 'block'
      | 'text'
      | 'dimension'
      | 'mleader'
      | 'hatch'
      | 'layer'
      | 'polyline'
      | 'line'
      | 'circle'
      | 'arc'
      | 'handle'
      | 'entity';
    matchMode: 'contains' | 'wildcard' | 'exact';
    entityType: string;
    layer: string;
    caseSensitive: boolean;
    highlightInCad?: boolean;
    zoomFirst?: boolean;
    preferredNativeTools?: NativeSearchTool[];
    nativeExecutionMode?: NativeExecutionMode;
    nativeColor?: string;
    nativeTargetLayer?: string;
  } {
    const mentionsBlock = /\b(?:blocs?|blocks?)\b/.test(norm);
    const mentionsText = /\b(?:textes?|mtext|dbtext)\b/.test(norm);
    const mentionsDimension = /\b(?:cotations?|cotes?|dimensions?|dim)\b/.test(norm);
    const mentionsMleader = /\b(?:mleaders?|reperes?|multireperes?)\b/.test(norm);
    const mentionsHatch = /\b(?:hachures?|hatch|hatches)\b/.test(norm);
    const mentionsPolyline = /\b(?:polylignes?|pline|lwpolyline)\b/.test(norm);
    const mentionsLine = /\b(?:lignes?|line)\b/.test(norm);
    const mentionsCircle = /\b(?:cercles?|circle)\b/.test(norm);
    const mentionsArc = /\b(?:arcs?)\b/.test(norm);
    const mentionsHandle = /\b(?:handles?|identifiant)\b/.test(norm);
    const mentionsLayer = /\b(?:calques?|layers?)\b/.test(norm);

    type TargetKind =
      | 'all'
      | 'block'
      | 'text'
      | 'dimension'
      | 'mleader'
      | 'hatch'
      | 'layer'
      | 'polyline'
      | 'line'
      | 'circle'
      | 'arc'
      | 'handle'
      | 'entity';

    const detectedEntity = slots.entityTypeParam;
    let searchTarget: TargetKind = 'all';
    if (mentionsBlock) searchTarget = 'block';
    else if (mentionsDimension) searchTarget = 'dimension';
    else if (mentionsMleader && detectedEntity !== 'LEADER') searchTarget = 'mleader';
    else if (mentionsHatch) searchTarget = 'hatch';
    else if (mentionsText && detectedEntity !== 'MTEXT') searchTarget = 'text';
    else if (mentionsHandle) searchTarget = 'handle';
    else if (detectedEntity && detectedEntity !== 'ALL') {
      const entityToTarget: Partial<Record<string, TargetKind>> = {
        BLOCK: 'block',
        TEXT: 'text',
        MTEXT: 'text',
        DIMENSION: 'dimension',
        MLEADER: 'mleader',
        HATCH: 'hatch',
        POLYLINE: 'polyline',
        LINE: 'line',
        CIRCLE: 'circle',
        ARC: 'arc',
      };
      searchTarget = entityToTarget[detectedEntity] || 'entity';
    } else if (mentionsPolyline) searchTarget = 'polyline';
    else if (mentionsLine) searchTarget = 'line';
    else if (mentionsCircle) searchTarget = 'circle';
    else if (mentionsArc) searchTarget = 'arc';
    else if (mentionsLayer) searchTarget = 'layer';

    const extractAfterKeyword = (re: RegExp): string => {
      const m = raw.match(re);
      const val = (m?.[1] || m?.[2] || m?.[3] || '').trim();
      if (!val || TARGET_STOP_WORDS.has(this.normalizer.normalize(val))) return '';
      return val;
    };

    let query = '';
    if (searchTarget === 'block') {
      const explicitBlock = this.extractNamedTarget(raw, 'block', context.availableBlocks);
      query = (explicitBlock || slots.quoted[0] || slots.patterns[0] || slots.blockTarget || '').trim();
    } else if (searchTarget === 'layer') {
      query = (slots.sourceLayerTarget || slots.layerTarget || slots.quoted[0] || slots.patterns[0] || '').trim();
    } else if (searchTarget === 'text') {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(/\b(?:textes?|mtext|dbtext)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i)
      ).trim();
    } else if (searchTarget === 'dimension') {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(/\b(?:cotations?|cotes?|dimensions?|dim)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.,-]+))/i)
      ).trim();
    } else if (searchTarget === 'hatch') {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(/\b(?:hachures?|hatch|motif)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i)
      ).trim();
    } else if (searchTarget === 'mleader') {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(/\b(?:mleaders?|reperes?|multireperes?)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i)
      ).trim();
    } else if (searchTarget === 'handle') {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(/\b(?:handles?|identifiant)\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Fa-f0-9*?]+))/i)
      ).trim();
    } else if (
      searchTarget === 'polyline' ||
      searchTarget === 'line' ||
      searchTarget === 'circle' ||
      searchTarget === 'arc' ||
      searchTarget === 'entity'
    ) {
      query = (slots.quoted[0] || slots.patterns[0] || '').trim();
    } else {
      query = (
        slots.quoted[0] ||
        slots.patterns[0] ||
        extractAfterKeyword(
          /\b(?:chercher|cherche|hercher|rechercher|recherche|trouver|trouve|localiser|localise|reperer|repere|search|find|locate)\b\s+(?:dans\s+autocad\s+|le\s+|la\s+|les\s+|des\s+|un\s+|une\s+)?(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i
        )
      ).trim();
    }

    const isExact = /\b(?:exact|exactement|nom\s+exact)\b/.test(norm);
    const hasWild = /[*?]/.test(query);
    const matchMode: 'contains' | 'wildcard' | 'exact' = isExact
      ? 'exact'
      : hasWild
        ? 'wildcard'
        : 'contains';

    const targetEntityTypeMap: Partial<Record<TargetKind, string>> = {
      block: 'BLOCK',
      text: 'TEXT',
      dimension: 'DIMENSION',
      mleader: 'MLEADER',
      hatch: 'HATCH',
      polyline: 'POLYLINE',
      line: 'LINE',
      circle: 'CIRCLE',
      arc: 'ARC',
    };
    const entityType =
      searchTarget === 'text' && slots.entityTypeParam === 'MTEXT'
        ? 'MTEXT'
        : targetEntityTypeMap[searchTarget] || slots.entityTypeParam || 'ALL';

    const layer =
      searchTarget === 'layer' ? '' : (slots.sourceLayerTarget || slots.layerTarget || '').trim();

    const caseSensitive = /\b(?:respecter\s+la\s+casse|sensible\s+a\s+la\s+casse|case\s+sensitive)\b/.test(norm);
    const preferredNativeTools = extractPreferredNativeTools(raw);
    const nativeExecutionMode: NativeExecutionMode = preferredNativeTools.includes('lisp')
      ? 'native_lisp'
      : 'hybrid';

    const hasInlineColorCmd = /\b(?:_?color|_?chprop)\b/i.test(raw);
    const nativeColor = hasInlineColorCmd && slots.colorParam ? slots.colorParam : '';
    const hasInlineLayerCmd = /\b_?-?layer\b/i.test(raw);
    const nativeTargetLayer =
      hasInlineLayerCmd && slots.destinationLayerTarget ? slots.destinationLayerTarget : '';

    return {
      query,
      searchTarget,
      matchMode,
      entityType,
      layer,
      caseSensitive,
      preferredNativeTools,
      nativeExecutionMode,
      ...(nativeColor ? { nativeColor } : {}),
      ...(nativeTargetLayer ? { nativeTargetLayer } : {}),
    };
  }

  public buildSlotBadges(kind: string, params: Record<string, unknown>): string[] {
    const badges: string[] = [];
    if (kind === 'source_search') {
      const targetLabels: Record<string, string> = {
        all: 'Tout',
        block: 'Blocs',
        text: 'Textes',
        dimension: 'Cotations',
        mleader: 'Repères',
        hatch: 'Hachures',
        layer: 'Calques',
        polyline: 'Polylignes',
        line: 'Lignes',
        circle: 'Cercles',
        arc: 'Arcs',
        handle: 'Handles',
        entity: 'Entités',
      };
      const searchTarget =
        typeof params.searchTarget === 'string' ? params.searchTarget : '';
      if (searchTarget && targetLabels[searchTarget]) {
        badges.push(`Cible: ${targetLabels[searchTarget]}`);
      }
      if (params.query) badges.push(`« ${String(params.query).trim()} »`);
      if (params.matchMode === 'wildcard') badges.push('Joker');
      else if (params.matchMode === 'exact') badges.push('Exact');
      if (Array.isArray(params.preferredNativeTools) && params.preferredNativeTools.length > 0) {
        const mapTool: Record<string, string> = {
          qselect: '_QSELECT',
          find: '_FIND',
          layer: '_LAYER',
          color: '_COLOR',
          lisp: 'LISP',
        };
        for (const t of params.preferredNativeTools) {
          if (mapTool[t]) badges.push(mapTool[t]);
        }
      }
      if (params.nativeTargetLayer) badges.push(`→ Calque: ${params.nativeTargetLayer}`);
      if (params.nativeColor) badges.push(`_COLOR: ${formatCadColorLabel(String(params.nativeColor))}`);
    }
    if (params.source && kind === 'source_select') {
      const srcLabels: Record<string, string> = {
        all: 'Tout le dessin',
        current_view: 'Vue actuelle',
        current_selection: 'Sélection courante',
        zone: 'Zone',
        manual: 'Manuel',
      };
      const sourceKey = typeof params.source === 'string' ? params.source : '';
      if (srcLabels[sourceKey]) badges.push(srcLabels[sourceKey]);
    }
    if (params.layer) badges.push(`Calque: ${params.layer}`);
    if (params.layerName) badges.push(`Calque: ${params.layerName}`);
    if (params.layerPattern) badges.push(`Calque: ${params.layerPattern}`);
    if (params.entityType && params.entityType !== 'ALL') badges.push(`Type: ${params.entityType}`);
    if (params.blockName) badges.push(`Bloc: ${params.blockName}`);
    if (params.blockPattern) badges.push(`Bloc: ${params.blockPattern}`);
    if (params.blockNamesText) badges.push(`Blocs: ${params.blockNamesText}`);
    if (params.sourceBlockNamesText && params.targetBlockName) {
      badges.push(`${params.sourceBlockNamesText} → ${params.targetBlockName}`);
    }
    if (params.color) badges.push(`Couleur: ${formatCadColorLabel(String(params.color))}`);
    if (params.includeXrefs) badges.push('+XRefs');
    if (typeof params.minBlockCount === 'number' && params.minBlockCount > 1) {
      badges.push(`Min: ${params.minBlockCount}`);
    }
    if (kind === 'distribute_polyline') {
      if (params.mode === 'equal_division') badges.push(`${params.count || 10} div.`);
      else if (params.mode === 'segment_midpoints') badges.push('Milieux');
      else badges.push(`Pas: ${params.step ?? 5}`);
    }
    if (kind === 'edit_attributes') {
      if (params.attributeTag) badges.push(`Tag: ${params.attributeTag}`);
      if (params.prefix) badges.push(`Préf: ${params.prefix}`);
      if (params.suffix) badges.push(`Suff: ${params.suffix}`);
      if (params.startNumber && params.startNumber !== 1) badges.push(`Départ: ${params.startNumber}`);
    }
    if (kind === 'transform') {
      const vec: string[] = [];
      if (typeof params.dx === 'number') vec.push(`dX=${params.dx}`);
      if (typeof params.dy === 'number') vec.push(`dY=${params.dy}`);
      if (typeof params.dz === 'number') vec.push(`dZ=${params.dz}`);
      if (vec.length > 0) badges.push(vec.join(', '));
      if (typeof params.copyCount === 'number' && params.copyCount > 1) {
        badges.push(`×${params.copyCount}`);
      }
    }
    if (kind === 'export') {
      badges.push(String(params.format || 'xlsx').toUpperCase());
      if (params.exportProfile === 'coordinates') badges.push('Coordonnées XYZ');
      else if (params.exportProfile === 'quantities') badges.push('Quantitatif');
      if (params.groupBy === 'blockName') badges.push('Par bloc');
      else if (params.groupBy === 'layer') badges.push('Par calque');
    }
    if (kind === 'cad_table') {
      if (params.placementMode === 'coordinates') {
        badges.push(`(${params.insertX ?? 0}, ${params.insertY ?? 0})`);
      } else if (params.placementMode === 'view_center') {
        badges.push('Centre vue');
      } else if (params.placementMode === 'interactive') {
        badges.push('Cliquer CAD');
      }
      if (params.zoomAfterInsert) badges.push('+Zoom');
    }
    if (kind === 'condition') {
      badges.push(`${params.operator || 'gt'} ${params.threshold ?? 0}`);
    }
    return badges;
  }
}
