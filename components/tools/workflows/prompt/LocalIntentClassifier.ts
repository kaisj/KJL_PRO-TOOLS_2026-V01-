import { CAD_COMMAND_PRESETS } from '../workflowTemplates';
import type { WorkflowNodeType } from '../workflowTypes';
import type { DistilledWorkflowStep, PromptIntentKind, PromptMappingRule } from './promptMappingTypes';
import {
  SlotExtractor,
  type ExtractedSlots,
  type SlotExtractionContext,
} from './SlotExtractor';
import { TextNormalizer } from './TextNormalizer';
import type { IntentMatch } from './types';

export class LocalIntentClassifier {
  private readonly normalizer: TextNormalizer;
  private readonly slotExtractor: SlotExtractor;

  constructor(
    normalizer: TextNormalizer = new TextNormalizer(),
    slotExtractor?: SlotExtractor
  ) {
    this.normalizer = normalizer;
    this.slotExtractor = slotExtractor ?? new SlotExtractor(normalizer);
  }

  private maskParameterTokens(normText: string): string {
    return normText
      .replace(/"[^"]*"|'[^']*'/g, ' __PARAM__ ')
      .replace(/#[0-9a-f]{6}\b/gi, ' __COLOR__ ')
      .replace(/\b(calque|layer)\s+[a-z0-9_*?.-]+/g, '$1 __LAYER__')
      .replace(/\b(blocs?|blocks?)\s+[a-z0-9_*?.-]+/g, '$1 __BLOCK__')
      .replace(/\b\d+(?:[.,]\d+)?\b/g, ' __NUM__ ');
  }

  public matchFullWorkflowRule(
    prompt: string,
    mappings?: PromptMappingRule[]
  ): PromptMappingRule | null {
    if (!mappings || mappings.length === 0) return null;
    const norm = this.normalizer.normalize(prompt);
    if (!norm) return null;
    const maskedPrompt = this.maskParameterTokens(norm);
    const maskedPromptCount = this.normalizer.tokenizeWords(maskedPrompt).length;

    let best: { rule: PromptMappingRule; score: number } | null = null;

    for (const m of mappings) {
      if (m.enabled === false) continue;
      if (m.scope !== 'workflow' || !Array.isArray(m.steps) || m.steps.length === 0) continue;

      const candidates = [m.normalizedPrompt, ...(m.keywords || '').split(/[|;]+/)]
        .map((c) => this.normalizer.normalize(c || ''))
        .filter(Boolean);

      for (const cand of candidates) {
        if (cand === norm) {
          return m;
        }
        // Fast exact substring trigger match for multi-alias trained chains (when trigger >= 5 chars)
        const containsScore =
          cand.length >= 6 && norm.includes(cand)
            ? 0.91
            : norm.length >= 8 && cand.includes(norm)
              ? 0.84
              : 0;
        const sim = this.normalizer.tokenSimilarity(norm, cand);
        const structSim =
          maskedPromptCount >= 3
            ? this.normalizer.tokenSimilarity(maskedPrompt, this.maskParameterTokens(cand))
            : 0;
        const effectiveScore = Math.max(
          containsScore,
          sim,
          structSim >= 0.82 ? structSim * 0.95 : 0
        );
        if (effectiveScore >= 0.72 && (!best || effectiveScore > best.score)) {
          best = { rule: m, score: effectiveScore };
        }
      }
    }

    return best ? best.rule : null;
  }

  public applySlotsToDistilledSteps(
    steps: DistilledWorkflowStep[],
    prompt: string,
    context: SlotExtractionContext = {}
  ): DistilledWorkflowStep[] {
    const norm = this.normalizer.normalize(prompt);
    const slots = this.slotExtractor.extractAll(prompt, norm, context);
    const quoted = this.normalizer.extractQuoted(prompt);

    return steps.map((step) => {
      const cfg = { ...(step.config || {}) };
      if (step.nodeType === 'source_query_entities') {
        if (slots.sourceLayerTarget || slots.layerTarget) {
          cfg.layer = slots.sourceLayerTarget || slots.layerTarget;
        }
        if (slots.blockTarget) cfg.blockName = slots.blockTarget;
        if (slots.entityTypeParam) cfg.entityType = slots.entityTypeParam;
      } else if (step.nodeType === 'source_search_cad') {
        const sp = this.slotExtractor.extractSearchParams(prompt, norm, slots, context);
        if (sp.query) cfg.query = sp.query;
        if (sp.searchTarget) cfg.searchTarget = sp.searchTarget;
        if (sp.matchMode) cfg.matchMode = sp.matchMode;
        if (sp.layer) cfg.layer = sp.layer;
        if (sp.entityType && sp.entityType !== 'ALL') cfg.entityType = sp.entityType;
        if (sp.caseSensitive) cfg.caseSensitive = true;
        if (sp.preferredNativeTools && sp.preferredNativeTools.length > 0) {
          cfg.preferredNativeTools = sp.preferredNativeTools;
        }
        if (sp.nativeExecutionMode) cfg.nativeExecutionMode = sp.nativeExecutionMode;
        if (sp.nativeColor) cfg.nativeColor = sp.nativeColor;
        if (sp.nativeTargetLayer) cfg.nativeTargetLayer = sp.nativeTargetLayer;
      } else if (step.nodeType === 'logic_filter') {
        if (slots.blockTarget) cfg.blockPattern = slots.blockTarget;
        if (slots.sourceLayerTarget || slots.layerTarget) {
          cfg.layerPattern = slots.sourceLayerTarget || slots.layerTarget;
        }
      } else if (step.nodeType === 'action_batch_modify') {
        if (slots.destinationLayerTarget || slots.layerTarget) {
          cfg.layer = slots.destinationLayerTarget || slots.layerTarget;
        }
        if (slots.colorParam) cfg.color = slots.colorParam;
      } else if (step.nodeType === 'action_create_layer') {
        if (slots.destinationLayerTarget || slots.layerTarget) {
          cfg.layerName = slots.destinationLayerTarget || slots.layerTarget;
        }
        if (slots.colorParam) cfg.color = slots.colorParam;
      } else if (step.nodeType === 'action_colorize_blocks') {
        if (slots.colorParam) cfg.color = slots.colorParam;
        if (slots.blockTarget) cfg.blockNamesText = slots.blockTarget;
      } else if (step.nodeType === 'action_highlight_blocks') {
        if (slots.blockTarget) cfg.blockNamesText = slots.blockTarget;
      } else if (step.nodeType === 'action_distribute_polyline') {
        const dp = this.slotExtractor.extractDistributePolylineParams(
          norm,
          quoted,
          slots.destinationLayerTarget || slots.layerTarget,
          slots.blockTarget
        );
        if (slots.blockTarget) cfg.blockName = dp.blockName;
        if (slots.destinationLayerTarget || slots.layerTarget) cfg.layer = dp.layer;
        if (/\b(?:tous\s+les|pas|espacement|diviser|milieu)\b/.test(norm)) {
          cfg.mode = dp.mode;
          cfg.step = dp.step;
          cfg.count = dp.count;
        }
      } else if (step.nodeType === 'action_edit_attributes') {
        const ep = this.slotExtractor.extractEditAttributesParams(prompt, norm, quoted);
        if (ep.attributeTag) cfg.attributeTag = ep.attributeTag;
        if (ep.prefix) cfg.prefix = ep.prefix;
        if (ep.suffix) cfg.suffix = ep.suffix;
        if (ep.startNumber && /\b(?:depart|debut|start|a partir de)\b/.test(norm)) {
          cfg.startNumber = ep.startNumber;
        }
      } else if (step.nodeType === 'action_cad_command') {
        const targetLayer = slots.destinationLayerTarget || slots.layerTarget;
        if (targetLayer && typeof cfg.argsText === 'string' && cfg.argsText.includes('{{layer}}')) {
          cfg.argsText = cfg.argsText.replace(/\{\{layer\}\}/g, targetLayer);
        }
      } else if (step.nodeType === 'output_cad_table') {
        const tp = this.slotExtractor.extractCadTableParams(
          prompt,
          norm,
          slots.destinationLayerTarget || slots.layerTarget
        );
        if (tp.layer) cfg.layer = tp.layer;
        if (tp.placementMode === 'coordinates') {
          cfg.placementMode = 'coordinates';
          cfg.insertX = tp.insertX;
          cfg.insertY = tp.insertY;
          cfg.insertZ = tp.insertZ;
        } else if (tp.placementMode === 'view_center') {
          cfg.placementMode = 'view_center';
        }
        if (tp.zoomAfterInsert) cfg.zoomAfterInsert = true;
      } else if (step.nodeType === 'output_export_excel') {
        if (norm.includes('csv')) cfg.format = 'csv';
        else if (norm.includes('xlsx') || norm.includes('excel')) cfg.format = 'xlsx';
        if (slots.exportParams.exportProfile !== 'auto') {
          cfg.exportProfile = slots.exportParams.exportProfile;
        }
        if (slots.exportParams.groupBy) cfg.groupBy = slots.exportParams.groupBy;
      }
      return { ...step, config: cfg };
    });
  }

  public matchCustomSegmentMapping(
    segment: string,
    mappings?: PromptMappingRule[]
  ): IntentMatch | null {
    if (!mappings || mappings.length === 0) return null;
    const s = this.normalizer.normalize(segment);
    let bestMatch: { rule: PromptMappingRule; score: number } | null = null;

    for (const m of mappings) {
      if (m.enabled === false) continue;
      if (m.scope === 'workflow' && Array.isArray(m.steps) && m.steps.length > 0) continue;

      const keys = this.normalizer
        .normalize(m.keywords || '')
        .split(/[|,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (keys.length === 0) continue;

      for (const k of keys) {
        if (s === k) {
          bestMatch = { rule: m, score: 1100 };
          break;
        }
        if (s.includes(k)) {
          if (!bestMatch || bestMatch.score < 1000) bestMatch = { rule: m, score: 1000 };
        } else {
          const sim = this.normalizer.tokenSimilarity(s, k);
          if (sim >= 0.78 && (!bestMatch || bestMatch.score < 900 + sim * 50)) {
            bestMatch = { rule: m, score: 900 + sim * 50 };
          }
        }
      }
      if (bestMatch?.score === 1100) break;
    }

    if (!bestMatch) return null;
    const m = bestMatch.rule;
    let extra: Record<string, unknown> = {};
    if (m.configJson && m.configJson.trim()) {
      try {
        const parsed = JSON.parse(m.configJson);
        if (parsed && typeof parsed === 'object') extra = parsed;
      } catch {
        // ignore invalid user JSON
      }
    }
    return {
      kind: m.intent,
      score: bestMatch.score,
      params: extra,
      label: `Règle apprise: ${m.keywords.split(/[|,;]/)[0]?.trim() || m.intent}`,
      matchedRuleId: m.id,
      explicitNodeType:
        m.nodeType && m.nodeType !== 'macro_pipeline'
          ? (m.nodeType as WorkflowNodeType)
          : undefined,
      slotBadges: this.slotExtractor.buildSlotBadges(m.intent, extra),
    };
  }

  public scoreIntent(
    segmentRaw: string,
    prev?: IntentMatch,
    context: SlotExtractionContext = {}
  ): IntentMatch[] {
    const raw = segmentRaw.trim();
    const s = this.normalizer.normalize(raw);
    const words = this.normalizer.tokenizeWords(s);
    const slots = this.slotExtractor.extractAll(raw, s, context);
    const {
      quoted,
      patterns,
      colorParam,
      entityTypeParam,
      layerTarget,
      sourceLayerTarget,
      destinationLayerTarget,
      blockTarget,
      selectSource,
      minBlockCount,
      maxResults,
      transformParams,
      exportParams,
      highlightParams,
    } = slots;

    const hasAny = (needles: string[]) => this.normalizer.hasAny(s, needles);
    const fuzzyHasWord = (targets: string[]) => this.normalizer.fuzzyHasWord(words, targets);
    const matches: IntentMatch[] = [];

    const add = (
      kind: PromptIntentKind,
      score: number,
      label: string,
      params: Record<string, unknown> = {},
      warning?: string,
      fuzzy = false
    ) => {
      matches.push({
        kind,
        score,
        label,
        params,
        warning,
        fuzzy,
        slotBadges: this.slotExtractor.buildSlotBadges(kind, params),
      });
    };

    // --- SOURCES ---
    const isSelectPhrase = hasAny([
      'selectionne',
      'selectionnez',
      'selectionner',
      'selectionnee',
      'selection courante',
      'selection actuelle',
      'current selection',
      'vue courante',
      'vue actuelle',
      'current view',
      'selected',
      'selection autocad',
      'ma selection',
    ]);

    if (isSelectPhrase) {
      const selFilters: Record<string, unknown> = {};
      if (entityTypeParam && entityTypeParam !== 'ALL') selFilters.entityTypes = [entityTypeParam];
      if (sourceLayerTarget || layerTarget) selFilters.layers = [sourceLayerTarget || layerTarget];
      if (colorParam) selFilters.colors = [colorParam];
      if (maxResults) selFilters.maxResults = maxResults;
      add('source_select', 100, 'Sélection AutoCAD', {
        source: selectSource || 'manual',
        operation: 'none',
        filters: selFilters,
      });
    } else if (fuzzyHasWord(['selectionner', 'selectionne', 'selection', 'selected'])) {
      add(
        'source_select',
        74,
        'Sélection AutoCAD',
        { source: selectSource || 'manual', operation: 'none' },
        undefined,
        true
      );
    }

    if (
      hasAny([
        'scanner blocs',
        'scanner les blocs',
        'scan blocs',
        'inventaire blocs',
        'inventaire des blocs',
        'liste des blocs',
        'block count',
        'compter blocs',
        'compter les blocs',
      ])
    ) {
      add('source_scan_blocks', 96, 'Scanner les blocs', {
        includeXrefs: hasAny(['xref', 'references externes']),
      });
    }

    if (
      hasAny([
        'lire calques',
        'lire les calques',
        'lister calques',
        'lister les calques',
        'liste des calques',
        'calques et metre',
        'metre par calque',
      ])
    ) {
      add('source_layers', 94, 'Lire calques & métré', {
        includeTakeoff: !s.includes('sans metre'),
      });
    }

    if (hasAny(['handles manuels', 'liste handles', 'injecter handles'])) {
      add('source_manual_handles', 92, 'Handles manuels', {
        handlesText: quoted[0] || '',
      });
    }

    if (
      hasAny([
        'requete',
        'rechercher objets',
        'chercher objets',
        'rechercher entites',
        'chercher entites',
        'tout le dessin',
        'dans le dessin',
        'toutes les entites',
        'tous les blocs',
        'toutes les polylignes',
        'toutes les lignes',
        'tous les textes',
        'tous les objets',
        'query',
      ])
    ) {
      add('source_query', 92, 'Requête entités DWG', {
        layer: sourceLayerTarget || layerTarget || '',
        entityType: entityTypeParam || 'ALL',
        blockName:
          entityTypeParam === 'BLOCK' || hasAny(['bloc', 'blocs', 'block'])
            ? blockTarget || ''
            : '',
        ...(maxResults ? { maxResults } : {}),
      });
    }

    const isExactSearchPhrase =
      /\b(?:chercher|cherche|cherchez|rechercher|recherche|recherchez|trouver|trouve|trouvez|retrouver|retrouve|localiser|localise|localisez|reperer|repere|reperez|search|find|locate)\b/.test(
        s
      );
    const isFuzzySearchPhrase =
      !isExactSearchPhrase &&
      fuzzyHasWord(['chercher', 'rechercher', 'trouver', 'localiser', 'reperer', 'search', 'locate']);
    if (isExactSearchPhrase || isFuzzySearchPhrase) {
      const sp = this.slotExtractor.extractSearchParams(raw, s, slots, context);
      const searchLabel = sp.query
        ? `Chercher « ${sp.query} »`
        : sp.layer
          ? `Chercher (${sp.layer})`
          : 'Chercher dans AutoCAD';
      add(
        'source_search',
        isExactSearchPhrase ? 99 : 93,
        searchLabel,
        {
          ...sp,
          ...(maxResults ? { maxResults } : {}),
        },
        !sp.query && !sp.layer && sp.entityType === 'ALL'
          ? 'Terme de recherche à préciser.'
          : undefined,
        isFuzzySearchPhrase
      );
    }

    // --- LOGIC ---
    const mentionsBlocks = hasAny(['bloc', 'blocs', 'block', 'blocks']);
    const mentionsLayer = hasAny(['calque', 'calques', 'layer', 'layers']);
    const mentionsOnly = hasAny([
      'filtrer',
      'filtre',
      'filtrez',
      'filtrage',
      'seulement',
      'uniquement',
      'contenant',
      'contient',
      'nom contient',
      'garder',
      'isoler',
    ]);
    if (
      mentionsOnly ||
      ((mentionsBlocks || mentionsLayer) &&
        (quoted.length > 0 || patterns.length > 0 || Boolean(blockTarget)) &&
        prev &&
        (prev.kind.startsWith('source_') || prev.kind === 'filter' || prev.kind === 'transform'))
    ) {
      const bp = mentionsBlocks ? blockTarget || quoted[0] || patterns[0] || '' : '';
      const lp = mentionsLayer ? sourceLayerTarget || layerTarget || quoted[0] || patterns[0] || '' : '';
      add(
        'filter',
        mentionsOnly ? 90 : 75,
        'Filtrer contexte',
        {
          blockPattern: bp,
          layerPattern: lp,
          entityType: entityTypeParam || (mentionsBlocks ? 'BLOCK' : 'ALL'),
          ...(minBlockCount ? { minBlockCount } : {}),
        },
        !bp && !lp && mentionsBlocks && !minBlockCount
          ? 'Filtre blocs détecté sans motif (à compléter).'
          : undefined
      );
    } else if (fuzzyHasWord(['filtrer', 'filtre', 'isoler'])) {
      add(
        'filter',
        74,
        'Filtrer contexte',
        {
          blockPattern: blockTarget || '',
          layerPattern: sourceLayerTarget || layerTarget || '',
          entityType: entityTypeParam || 'ALL',
        },
        undefined,
        true
      );
    }

    if (hasAny(['pour chaque', 'boucle', 'foreach', 'chaque calque', 'chaque bloc', 'iterer'])) {
      add('foreach', 93, 'Boucle Calque / Bloc', {
        iterateBy: mentionsBlocks ? 'block' : 'layer',
        filterPattern: blockTarget || layerTarget || quoted[0] || patterns[0] || '',
      });
    }

    if (
      /\bsi\b/.test(s) ||
      hasAny(['condition', '> ', '>=', '< ', '<=', 'superieur', 'inferieur', 'egal', 'au moins', 'plus de'])
    ) {
      let operator = 'gt';
      if (hasAny(['>=', 'au moins', 'superieur ou egal'])) operator = 'gte';
      else if (hasAny(['<=', 'au plus', 'inferieur ou egal'])) operator = 'lte';
      else if (hasAny(['<', 'inferieur', 'moins de'])) operator = 'lt';
      else if (hasAny(['=', 'egal'])) operator = 'eq';
      const numMatch = s.match(/(?:>|>=|<|<=|=|a|de|au moins|plus de|moins de)\s*(\d+)/);
      add('condition', 84, 'Condition / branche', {
        operator,
        threshold: numMatch ? Number(numMatch[1]) : 0,
        targetMetric: mentionsBlocks ? 'blocks' : mentionsLayer ? 'layers' : 'auto',
      });
    }

    if (hasAny(['validation', 'valider', 'pause', 'confirmer', 'confirmation'])) {
      add('pause', 86, 'Validation manuelle');
    }

    // --- ACTIONS ---
    if (
      hasAny([
        'modifier proprietes',
        'changer calque',
        'changer de calque',
        'mettre sur calque',
        'mettre sur le calque',
        'passer sur calque',
        'passer sur le calque',
        'deplacer sur le calque',
        'affecter calque',
        'changer couleur',
        'changer la couleur',
        'changer type de ligne',
        'epaisseur',
        'echelle ligne',
      ]) ||
      (/\b(?:mettre|passer|basculer|affecter|transferer)\b/.test(s) &&
        /\b(?:sur|vers|au)\s+(?:le\s+)?calque\b/.test(s) &&
        Boolean(destinationLayerTarget || layerTarget)) ||
      (hasAny(['modifier', 'standardiser']) && Boolean(destinationLayerTarget || layerTarget || colorParam))
    ) {
      add('batch_modify', 95, 'Modifier propriétés', {
        layer: destinationLayerTarget || layerTarget || '',
        color: colorParam || '',
      });
    }

    if (hasAny(['creer calque', 'nouveau calque', 'standardiser calque', 'normaliser calque'])) {
      add('create_layer', 95, 'Standardiser calque', {
        layerName: destinationLayerTarget || layerTarget || quoted[0] || 'KJL_STANDARD',
        color: colorParam || '3',
      });
    }

    const colorizeNeedles = [
      'coloriser',
      'colorer',
      'teinter',
      'colorier',
      'colorize',
      'colorizer',
      'coloriz',
      'colorise',
      'colorie',
    ];
    const mettreEnCouleur =
      /\b(?:mettre|mets|mettez|passer|passez)\b[^.;,]{0,30}\b(?:en|de)\s+(?:couleur\s+)?(?:rouge|vert|verte|jaune|bleu|bleue|cyan|magenta|blanc|blanche|noir|noire|gris|grise|orange|violet|violette|rose|marron|brun|or|argent)\b/.test(
        s
      );
    if (
      (hasAny(colorizeNeedles) ||
        mettreEnCouleur ||
        (!/\b_?(?:color|chprop)\b/i.test(raw) &&
          fuzzyHasWord(['coloriser', 'colorier', 'colorer', 'colorizer']))) &&
      (mentionsBlocks || !layerTarget || Boolean(colorParam))
    ) {
      add(
        'colorize_blocks',
        95,
        'Coloriser blocs',
        {
          color: colorParam || '30',
          blockNamesText: quoted.join(', ') || patterns.join(', ') || blockTarget || '',
        },
        undefined,
        !hasAny(colorizeNeedles) && !mettreEnCouleur
      );
    }

    if (
      hasAny([
        'effacer surbrillance',
        'supprimer surbrillance',
        'enlever surbrillance',
        'retirer surbrillance',
        'nettoyer halo',
        'supprimer halo',
        'retirer halo',
        'clear highlight',
        'enlever halo',
        'enlever cadre',
        'retirer cadre',
        'supprimer cadre',
      ])
    ) {
      add('clear_highlights', 97, 'Effacer surbrillances');
    } else if (
      hasAny([
        'surbrillance',
        'surligner',
        'surligne',
        'surlignez',
        'highlight',
        'halo',
        'mettre en evidence',
        'encadrer',
        'encadre',
        'encadrez',
        'entourer',
        'entoure',
        'entourez',
        'mettre un cadre',
        'cadre autour',
        'frame',
      ]) ||
      fuzzyHasWord(['encadrer', 'entourer', 'surligner', 'surbrillance', 'highlight'])
    ) {
      const exactHighlight = hasAny([
        'surbrillance',
        'surligner',
        'surligne',
        'surlignez',
        'highlight',
        'halo',
        'mettre en evidence',
        'encadrer',
        'encadre',
        'encadrez',
        'entourer',
        'entoure',
        'entourez',
        'mettre un cadre',
        'cadre autour',
        'frame',
      ]);
      add(
        'highlight_blocks',
        exactHighlight ? 95 : 88,
        hasAny(['encadrer', 'encadre', 'encadrez', 'entourer', 'entoure', 'entourez', 'cadre', 'frame'])
          ? 'Encadrer / Surbrillance blocs'
          : 'Surbrillance blocs',
        {
          blockNamesText: quoted.join(', ') || patterns.join(', ') || blockTarget || '',
          ...(highlightParams.paddingPercent !== undefined
            ? { paddingPercent: highlightParams.paddingPercent }
            : {}),
          ...(highlightParams.transparency !== undefined
            ? { transparency: highlightParams.transparency }
            : {}),
        },
        undefined,
        !exactHighlight
      );
    }

    if (
      hasAny([
        'calepiner',
        'calepinage',
        'repartir sur polyligne',
        'distribuer sur polyligne',
        'implanter le long',
        'poser des blocs le long',
      ])
    ) {
      add(
        'distribute_polyline',
        96,
        'Calepiner polyligne',
        this.slotExtractor.extractDistributePolylineParams(s, quoted, layerTarget, blockTarget)
      );
    } else if (fuzzyHasWord(['calepiner', 'calepinage'])) {
      add(
        'distribute_polyline',
        78,
        'Calepiner polyligne',
        this.slotExtractor.extractDistributePolylineParams(s, quoted, layerTarget, blockTarget),
        undefined,
        true
      );
    }

    if (
      hasAny([
        'renumeroter',
        'numeroter',
        'editer attribut',
        'modifier attribut',
        'attributs',
        'prefixe',
        'suffixe',
      ])
    ) {
      add(
        'edit_attributes',
        95,
        'Éditer / renuméroter attributs',
        this.slotExtractor.extractEditAttributesParams(raw, s, quoted)
      );
    } else if (fuzzyHasWord(['renumeroter', 'numeroter', 'attribut'])) {
      add(
        'edit_attributes',
        76,
        'Éditer attributs',
        this.slotExtractor.extractEditAttributesParams(raw, s, quoted),
        undefined,
        true
      );
    }

    // Transform actions
    if (hasAny(['effacer', 'supprimer', 'erase', 'delete']) && !hasAny(['surbrillance', 'halo'])) {
      add('transform', 92, 'Effacer', { transformMode: 'erase', ...transformParams });
    }
    if (hasAny(['deplacer', 'move']) && !hasAny(['sur le calque', 'vers le calque'])) {
      add('transform', 92, 'Déplacer', { transformMode: 'move', ...transformParams });
    }
    if (hasAny(['copier', 'copy', 'dupliquer'])) {
      add('transform', 92, 'Copier', { transformMode: 'copy', ...transformParams });
    }
    if (hasAny(['miroir', 'mirror'])) {
      add('transform', 92, 'Miroir', { transformMode: 'mirror', ...transformParams });
    }

    if (hasAny(['nettoyage', 'nettoyer dwg', 'nettoyer dessin', 'nettoyer plan', 'cleanup', 'overkill', 'audit'])) {
      add('cleanup', 90, 'Nettoyage DWG', {
        audit: true,
        overkill: true,
        purge: true,
      });
    }
    if (hasAny(['purger blocs', 'purge blocs', 'purge block', 'purger inutilises', 'blocs inutilises'])) {
      add('purge_blocks', 91, 'Purger blocs inutilisés');
    } else if (hasAny(['purger', 'purge']) || fuzzyHasWord(['nettoyer', 'purger'])) {
      add('cleanup', 85, 'Nettoyage DWG (Purge)');
    }

    const replaceMatch = raw.match(
      /remplacer\s+(?:le\s+bloc\s+|les\s+blocs\s+)?["']?([A-Za-z0-9_*?.-]+)["']?\s+par\s+["']?([A-Za-z0-9_.-]+)["']?/i
    );
    if (replaceMatch) {
      const srcPat = this.slotExtractor.resolveKnownCandidate(
        replaceMatch[1],
        context.availableBlocks
      );
      const tgtBlk = this.slotExtractor.resolveKnownCandidate(
        replaceMatch[2],
        context.availableBlocks
      );
      add('replace_blocks', 97, `Remplacer ${srcPat || replaceMatch[1]} → ${tgtBlk || replaceMatch[2]}`, {
        sourceBlockNamesText: srcPat || replaceMatch[1],
        targetBlockName: tgtBlk || replaceMatch[2],
      });
    } else if (hasAny(['remplacer bloc', 'remplacer les blocs', 'replace block', 'substituer bloc'])) {
      add('replace_blocks', 84, 'Remplacer blocs', {
        sourceBlockNamesText: quoted[0] || '',
        targetBlockName: quoted[1] || '',
      });
    }

    if (hasAny(['script lisp', 'macro lisp', 'script autocad', 'lisp'])) {
      add('cad_script', 92, 'Macro / Script LISP', {
        scriptText: quoted[0] || '_.REGENALL',
      });
    }

    // CAD command / aliases / native action phrases
    this.scoreCadCommandAliases(
      raw,
      s,
      quoted,
      add,
      layerTarget || destinationLayerTarget || sourceLayerTarget,
      colorParam
    );

    // --- OUTPUTS & TAKEOFF ---
    if (hasAny(['zoom', 'zoomer', 'cadrer', 'centrer vue'])) {
      add('zoom', 88, 'Zoom AutoCAD');
    }
    if (
      hasAny([
        'export excel',
        'vers excel',
        'en excel',
        'exporter excel',
        'exporter en excel',
        'excel',
        'csv',
        'export coordonnees',
        'exporter coordonnees',
        'exporter les coordonnees',
        'quantitatif',
      ])
    ) {
      add('export', 97, 'Export Excel/CSV', exportParams);
    } else if (fuzzyHasWord(['exporter', 'export', 'excel'])) {
      add('export', 76, 'Export Excel/CSV', exportParams, undefined, true);
    }

    const wantsCadTable =
      hasAny([
        'tableau autocad',
        'table autocad',
        'cad table',
        'inserer tableau',
        'insere tableau',
        'creer tableau',
        'cree tableau',
        'tableau metre',
        'tableau de metre',
        'tableau de coordonnee',
        'tableau des coordonnee',
        'tableau coordonnee',
      ]) ||
      /\btableau\b.{0,80}\b(?:autocad|cad|dwg)\b/.test(s) ||
      /\b(?:inser\w*|creer|creez|cree|ajout\w*|plac\w*)\b\s+(?:un\s+|le\s+|la\s+|mon\s+)?tableau\b/.test(s);
    if (wantsCadTable) {
      add(
        'cad_table',
        90,
        'Tableau AutoCAD',
        this.slotExtractor.extractCadTableParams(raw, s, layerTarget)
      );
    }
    if (hasAny(['bilan', 'resume', 'rapport', 'synthese'])) {
      add('summary', 78, 'Bilan & synthèse');
    }
    if (hasAny(['mleader', 'mleaders', 'synchroniser metre', 'calculer metre', 'metre'])) {
      add('takeoff', s.includes('mleader') ? 92 : 82, 'Métré & MLeaders', {
        layerName: sourceLayerTarget || layerTarget || '',
        syncMLeaders: !s.includes('sans mleader'),
      });
    }

    // Context heuristics
    if (
      !matches.some((m) => m.kind === 'filter') &&
      mentionsBlocks &&
      (quoted.length > 0 || patterns.length > 0 || Boolean(blockTarget)) &&
      prev &&
      ['source_select', 'source_query', 'source_search', 'source_scan_blocks'].includes(prev.kind)
    ) {
      add('filter', 84, 'Filtrer blocs', {
        blockPattern: blockTarget || quoted[0] || patterns[0],
        entityType: 'BLOCK',
      });
    }

    if (
      !matches.some((m) => m.kind === 'source_select') &&
      hasAny(['selection', 'selected']) &&
      mentionsBlocks
    ) {
      add('source_select', 90, 'Sélection AutoCAD');
    }

    return matches.sort((a, b) => b.score - a.score);
  }

  /**
   * Decomposes single natural clauses that pack BOTH a Source/Target + Action/Output
   * without explicit separators (e.g., "exporter les coordonnées des blocs PT* vers excel",
   * "mettre les blocs VANNE* du calque VRD sur le calque EAU").
   */
  public resolveSegmentIntents(
    segmentRaw: string,
    prev?: IntentMatch,
    mappings?: PromptMappingRule[],
    context: SlotExtractionContext = {}
  ): IntentMatch[] {
    const mapped = this.matchCustomSegmentMapping(segmentRaw, mappings);
    if (mapped) return [mapped];

    const candidates = this.scoreIntent(segmentRaw, prev, context);
    if (candidates.length === 0) return [];

    const raw = segmentRaw.trim();
    const s = this.normalizer.normalize(raw);
    const slots = this.slotExtractor.extractAll(raw, s, context);

    // Case A: Explicit single-phrase "source -> action/output" without commas
    const best = candidates[0];
    if (!prev) {
      const targetsSpecificEntities = Boolean(
        slots.blockTarget ||
          slots.sourceLayerTarget ||
          (slots.entityTypeParam && slots.entityTypeParam !== 'ALL')
      );

      // e.g. "exporter les coordonnées des blocs PT* du calque VRD vers excel"
      if (best.kind === 'export' && targetsSpecificEntities) {
        const srcKind: PromptIntentKind =
          best.params.exportProfile === 'quantities' && !slots.sourceLayerTarget && !slots.blockTarget
            ? 'source_scan_blocks'
            : 'source_query';
        const srcParams =
          srcKind === 'source_scan_blocks'
            ? { includeXrefs: this.normalizer.hasAny(s, ['xref', 'references externes']) }
            : {
                layer: slots.sourceLayerTarget || slots.layerTarget || '',
                entityType:
                  slots.entityTypeParam || (slots.blockTarget ? 'BLOCK' : 'ALL'),
                blockName: slots.blockTarget || '',
              };
        const srcMatch: IntentMatch = {
          kind: srcKind,
          score: 94,
          label: srcKind === 'source_scan_blocks' ? 'Scanner les blocs' : 'Requête entités DWG',
          params: srcParams,
          slotBadges: this.slotExtractor.buildSlotBadges(srcKind, srcParams),
        };
        return [srcMatch, best];
      }

      // e.g. "mettre les blocs VANNE* du calque VRD sur le calque EAU"
      if (
        best.kind === 'batch_modify' &&
        (slots.sourceLayerTarget || slots.blockTarget || slots.entityTypeParam)
      ) {
        const srcParams = {
          layer: slots.sourceLayerTarget || '',
          entityType: slots.entityTypeParam || (slots.blockTarget ? 'BLOCK' : 'ALL'),
          blockName: slots.blockTarget || '',
        };
        const srcMatch: IntentMatch = {
          kind: 'source_query',
          score: 93,
          label: 'Requête entités DWG',
          params: srcParams,
          slotBadges: this.slotExtractor.buildSlotBadges('source_query', srcParams),
        };
        return [srcMatch, best];
      }

      // e.g. "coloriser les blocs VANNE* du calque VRD en vert" or "surbrillance des blocs PT*"
      if (
        (best.kind === 'colorize_blocks' || best.kind === 'highlight_blocks') &&
        (slots.sourceLayerTarget || slots.layerTarget || slots.blockTarget)
      ) {
        const srcParams = {
          layer: slots.sourceLayerTarget || slots.layerTarget || '',
          entityType: 'BLOCK',
          blockName: slots.blockTarget || '',
        };
        const srcMatch: IntentMatch = {
          kind: 'source_query',
          score: 92,
          label: 'Requête entités DWG',
          params: srcParams,
          slotBadges: this.slotExtractor.buildSlotBadges('source_query', srcParams),
        };
        return [srcMatch, best];
      }
    }

    // Case B: A source and an action share the same clause without a separator
    // e.g. "trouve les blocs *pt* colorie-les en vert"
    const followUpKinds: PromptIntentKind[] = [
      'colorize_blocks',
      'highlight_blocks',
      'export',
      'batch_modify',
      'edit_attributes',
      'transform',
      'distribute_polyline',
    ];
    const sourceCandidate = candidates.find((c) => c.kind.startsWith('source_') && c.score >= 90);
    const actionCandidate = candidates.find(
      (c) =>
        c.kind !== sourceCandidate?.kind &&
        followUpKinds.includes(c.kind) &&
        c.score >= 90 &&
        !c.fuzzy
    );
    if (sourceCandidate && actionCandidate) {
      const isBlockColorAction =
        actionCandidate.kind === 'colorize_blocks' || actionCandidate.kind === 'highlight_blocks';
      const patternTarget = String(actionCandidate.params.blockNamesText || '');
      // With an upstream search, wildcard names must defer to the actual block names found.
      const sanitizedAction =
        isBlockColorAction && /[*?]/.test(patternTarget)
          ? {
              ...actionCandidate,
              params: { ...actionCandidate.params, blockNamesText: '' },
            }
          : actionCandidate;
      return [sourceCandidate, sanitizedAction];
    }

    // Standard single-intent pick with refinement heuristic when prev exists
    const single = this.pickFromCandidates(segmentRaw, candidates, prev, slots);
    return single ? [single] : [];
  }

  private pickFromCandidates(
    segment: string,
    candidates: IntentMatch[],
    prev?: IntentMatch,
    slots?: ExtractedSlots
  ): IntentMatch | null {
    if (candidates.length === 0) return null;
    if (prev && candidates.length > 1) {
      const refinement = candidates.find((c) =>
        [
          'filter',
          'transform',
          'batch_modify',
          'colorize_blocks',
          'highlight_blocks',
          'edit_attributes',
          'distribute_polyline',
          'export',
          'zoom',
          'cad_command',
          'summary',
          'pause',
        ].includes(c.kind)
      );
      const source = candidates.find((c) => c.kind.startsWith('source_'));
      if (
        refinement &&
        source &&
        this.normalizer.normalize(segment).length < 42 &&
        (this.normalizer.extractQuoted(segment).length > 0 ||
          Boolean(slots?.blockTarget) ||
          /bloc|block|layer|calque/.test(this.normalizer.normalize(segment)))
      ) {
        return refinement;
      }
    }
    return candidates[0];
  }

  private scoreCadCommandAliases(
    raw: string,
    s: string,
    quoted: string[],
    add: (
      kind: PromptIntentKind,
      score: number,
      label: string,
      params?: Record<string, unknown>,
      warning?: string
    ) => void,
    layerTarget?: string,
    colorParam?: string
  ): void {
    const angleMatch = s.match(/(?:rotation|rotate|pivoter|tourner)\s*(?:de)?\s*(-?\d+(?:[.,]\d+)?)/);
    const scaleMatch = s.match(/(?:echelle|scale|agrandir|reduire)\s*(?:de|x)?\s*(\d+(?:[.,]\d+)?)/);
    const distMatch = s.match(/(?:decaler|offset)\s*(?:de)?\s*(\d+(?:[.,]\d+)?)/);
    const layerArg = layerTarget || quoted[0] || '';
    const aciColorArg = colorParam && /^\d+$/.test(colorParam) ? colorParam : '1';

    // Rich natural-language native AutoCAD command phrases (recognized anywhere in clause)
    const nativePhrases: Array<{
      needles: string[];
      score: number;
      presetId: string;
      label: string;
      argsOverride?: string;
    }> = [
      { needles: ['purge regapp', 'purger regapp', 'purger les regapp', 'supprimer regapp'], score: 96, presetId: 'purge_regapps', label: 'Purge RegApps (-PURGE R)' },
      { needles: ['purge profondeur', 'purge profonde', 'purge totale', 'purger tout', 'purge all', 'purge -all'], score: 94, presetId: 'purge_all', label: 'Purge profonde (-PURGE A)' },
      { needles: ['purge geometrie', 'longueur nulle', 'geometries nulles'], score: 95, presetId: 'purge_zero_length', label: 'Purger géométries nulles (-PURGE Z)' },
      { needles: ['textes vides', 'purge texte'], score: 95, presetId: 'purge_empty_text', label: 'Purger textes vides (-PURGE E)' },
      { needles: ['regenall', 'regenerer tout', 'regenerer vues', 'regenerer dessin', 'regenerer'], score: 95, presetId: 'regen_all', label: 'Régénérer tout (REGENALL)' },
      { needles: ['zoom etendu', 'zoom extents', 'zoom global', 'zoom tout'], score: 96, presetId: 'zoom_extents', label: 'Zoom étendu (_ZOOM E)' },
      { needles: ['zoom precedent', 'zoom previous'], score: 95, presetId: 'zoom_previous', label: 'Zoom précédent (_ZOOM P)' },
      { needles: ['zoom objet', 'zoom selection'], score: 95, presetId: 'zoom_object', label: 'Zoom objet (_ZOOM O)' },
      { needles: ['qsave', 'enregistrer dwg', 'enregistrer le dwg', 'sauvegarder dwg', 'sauvegarder le dwg', 'sauvegarder plan', 'sauvegarder le plan', 'enregistrer plan'], score: 95, presetId: 'qsave_dwg', label: 'Enregistrer DWG (QSAVE)' },
      { needles: ['pedit', 'joindre polyligne', 'joindre les polylignes', 'assembler polyligne'], score: 96, presetId: 'pedit_join', label: 'Joindre polylignes (PEDIT)' },
      { needles: ['joindre', 'join'], score: 90, presetId: 'join_entities', label: 'Joindre (JOIN)' },
      { needles: ['flatten', 'aplatir en 2d', 'aplatir 2d', 'aplatir', 'mettre a z 0', 'projeter 2d'], score: 95, presetId: 'flatten_objects', label: 'Aplatir 2D (FLATTEN)' },
      { needles: ['burst', 'eclater bloc', 'eclater les blocs'], score: 96, presetId: 'burst_blocks', label: 'Éclater blocs (BURST)' },
      { needles: ['exploser', 'decomposer', 'explode'], score: 92, presetId: 'explode_capture', label: 'Exploser (EXPLODE)' },
      { needles: ['geler calque', 'geler le calque', 'freeze layer'], score: 96, presetId: 'layer_freeze', label: 'Geler calque (-LAYER F)', argsOverride: layerArg ? `F\n${layerArg}\n\n` : undefined },
      { needles: ['eteindre calque', 'eteindre le calque', 'layer off'], score: 96, presetId: 'layer_off', label: 'Éteindre calque (-LAYER OFF)', argsOverride: layerArg ? `OFF\n${layerArg}\n\n` : undefined },
      { needles: ['verrouiller calque', 'verrouiller le calque', 'lock layer'], score: 96, presetId: 'layer_lock', label: 'Verrouiller calque (-LAYER LO)', argsOverride: layerArg ? `LO\n${layerArg}\n\n` : undefined },
      { needles: ['deverrouiller calque', 'deverrouiller le calque', 'unlock layer'], score: 96, presetId: 'layer_unlock', label: 'Déverrouiller calque (-LAYER U)', argsOverride: layerArg ? `U\n${layerArg}\n\n` : undefined },
      { needles: ['laythw', 'degeler tous', 'liberer tous les calques', 'liberer calques'], score: 96, presetId: 'layer_thaw_all', label: 'Libérer tous calques (LAYTHW)' },
      { needles: ['layon', 'allumer tous', 'activer tous les calques', 'rallumer calques'], score: 96, presetId: 'layer_on_all', label: 'Activer tous calques (LAYON)' },
      { needles: ['layiso', 'isoler calque', 'isoler les calques'], score: 96, presetId: 'layer_isolate', label: 'Isoler calques (LAYISO)' },
      { needles: ['layuniso', 'desisoler'], score: 96, presetId: 'layer_unisolate', label: 'Désisoler calques (LAYUNISO)' },
      { needles: ['laymrg', 'fusionner calque', 'fusionner les calques'], score: 95, presetId: 'layer_merge', label: 'Fusionner calques (-LAYMRG)' },
      { needles: ['attsync', 'synchroniser attribut', 'synchro attribut'], score: 96, presetId: 'attsync_all', label: 'Synchroniser attributs (ATTSYNC)' },
      { needles: ['attdisp', 'afficher attribut'], score: 94, presetId: 'attdisp_normal', label: 'Affichage attributs (ATTDISP)' },
      { needles: ['hatchtoback', 'hachures derriere', 'hachures a l arriere', 'hachures arriere'], score: 96, presetId: 'hatch_back_order', label: 'Hachures arrière (HATCHTOBACK)' },
      { needles: ['texttofront', 'textes devant', 'textes au premier plan', 'cotes devant'], score: 96, presetId: 'text_to_front', label: 'Textes avant (TEXTTOFRONT)' },
      { needles: ['premier plan', 'draworder front'], score: 93, presetId: 'draworder_front', label: 'Premier plan (DRAWORDER F)' },
      { needles: ['arriere plan', 'draworder back'], score: 93, presetId: 'draworder_back', label: 'Arrière-plan (DRAWORDER B)' },
      { needles: ['recharger xref', 'recharger les xref', 'reload xref', 'xref reload'], score: 96, presetId: 'xref_reload_all', label: 'Recharger XRefs (-XREF R)' },
      { needles: ['decaler', 'offset'], score: 91, presetId: 'offset_distance', label: 'Décaler (OFFSET)', argsOverride: distMatch ? distMatch[1].replace(',', '.') : undefined },
      { needles: ['raccord', 'fillet'], score: 91, presetId: 'fillet_zero', label: 'Raccord R=0 (FILLET)' },
      { needles: ['aligner', 'align'], score: 91, presetId: 'align_entities', label: 'Aligner (ALIGN)' },
      { needles: ['matchprop', 'copier proprietes', 'copier les proprietes'], score: 94, presetId: 'matchprop_cmd', label: 'Copier propriétés (MATCHPROP)' },
      { needles: ['wblock', 'exporter en dwg', 'exporter selection dwg'], score: 94, presetId: 'wblock_selected', label: 'Export DWG (-WBLOCK)' },
      { needles: ['rotation', 'rotate', 'pivoter', 'tourner'], score: 90, presetId: 'rotate_interactive', label: 'Rotation (ROTATE)', argsOverride: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}` },
      { needles: ['echelle', 'scale', 'agrandir', 'reduire'], score: 89, presetId: 'scale_interactive', label: 'Échelle (SCALE)', argsOverride: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}` },
      { needles: ['_qselect', 'qselect', 'selection rapide'], score: 91, presetId: 'qselect_filter', label: 'Sélection rapide (_QSELECT)' },
      { needles: ['_find'], score: 91, presetId: 'find_text_cmd', label: 'Rechercher texte (_FIND)', argsOverride: quoted[0] || undefined },
      { needles: ['_chprop', 'chprop', 'couleur native'], score: 91, presetId: 'chprop_color', label: `Couleur sélection (_.CHPROP ${aciColorArg})`, argsOverride: `_P\n\n_C\n${aciColorArg}\n` },
      { needles: ['_color'], score: 91, presetId: 'chprop_color', label: `Couleur native (_COLOR ${aciColorArg})`, argsOverride: `_P\n\n_C\n${aciColorArg}\n` },
    ];

    for (const np of nativePhrases) {
      if (this.normalizer.hasAny(s, np.needles)) {
        const preset = CAD_COMMAND_PRESETS.find((p) => p.id === np.presetId);
        if (preset) {
          add('cad_command', np.score, np.label, {
            presetId: preset.id,
            command: preset.command,
            argsText: np.argsOverride ?? preset.argsText,
            selectionMode: preset.selectionMode,
            outputCaptureMode: preset.outputCaptureMode,
          });
          return;
        }
      }
    }

    const aliasMap: Record<
      string,
      { command: string; argsText?: string; selectionMode?: 'pickfirst' | 'none' }
    > = {
      ef: { command: '_.ERASE', selectionMode: 'pickfirst' },
      e: { command: '_.ERASE', selectionMode: 'pickfirst' },
      erase: { command: '_.ERASE', selectionMode: 'pickfirst' },
      cp: { command: '_.COPY', selectionMode: 'pickfirst' },
      copy: { command: '_.COPY', selectionMode: 'pickfirst' },
      m: { command: '_.MOVE', selectionMode: 'pickfirst' },
      d: { command: '_.MOVE', selectionMode: 'pickfirst' },
      dp: { command: '_.MOVE', selectionMode: 'pickfirst' },
      move: { command: '_.MOVE', selectionMode: 'pickfirst' },
      mi: { command: '_.MIRROR', selectionMode: 'pickfirst' },
      mirror: { command: '_.MIRROR', selectionMode: 'pickfirst' },
      ro: { command: '_.ROTATE', argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`, selectionMode: 'pickfirst' },
      ec: { command: '_.SCALE', argsText: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}`, selectionMode: 'pickfirst' },
      x: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
      j: { command: '_.JOIN', selectionMode: 'pickfirst' },
      pe: { command: '_.PEDIT', argsText: 'M\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>', selectionMode: 'pickfirst' },
      dc: { command: '_.OFFSET', argsText: distMatch ? distMatch[1].replace(',', '.') : '1.0', selectionMode: 'pickfirst' },
      al: { command: '_.ALIGN', selectionMode: 'pickfirst' },
      ma: { command: '_.MATCHPROP', selectionMode: 'pickfirst' },
      dr: { command: '_.DRAWORDER', argsText: 'F', selectionMode: 'pickfirst' },
      bo: { command: '_.-BOUNDARY', selectionMode: 'none' },
      wb: { command: '_.-WBLOCK', selectionMode: 'pickfirst' },
      rea: { command: '_.REGENALL', selectionMode: 'none' },
      co: { command: '_.PASTESPEC', selectionMode: 'none' },
      l: { command: '_.LINE', selectionMode: 'none' },
      pl: { command: '_.PLINE', selectionMode: 'none' },
      la: { command: '_.-LAYER', selectionMode: 'none' },
    };
    const firstToken = s.split(/\s+/)[0] || '';
    if (aliasMap[firstToken]) {
      const a = aliasMap[firstToken];
      add('cad_command', 88, `Commande ${a.command}`, {
        command: a.command,
        argsText: a.argsText || '',
        selectionMode: a.selectionMode || 'none',
      });
    } else if (/^_?-?\.?layer\b/i.test(raw.trim())) {
      const layerArgRaw =
        raw.match(/^_?-?\.?layer\b(?:\s*(?:=|:)\s*|\s+)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+))/i);
      const targetLyr = (layerArgRaw?.[1] || layerArgRaw?.[2] || layerArgRaw?.[3] || layerArg || '').trim();
      add('cad_command', 91, targetLyr ? `Calque natif (_.-LAYER ${targetLyr})` : 'Calque natif (_.-LAYER)', {
        presetId: 'custom',
        command: '_.-LAYER',
        argsText: targetLyr ? `_M\n${targetLyr}\n` : '',
        selectionMode: 'none',
        outputCaptureMode: 'upstream',
      });
    } else if (/^_\.?-?[A-Z0-9-]+$/i.test(raw)) {
      const normalizedCmd = raw.toUpperCase();
      const matchedPreset = CAD_COMMAND_PRESETS.find(
        (p) => p.command.toUpperCase() === normalizedCmd
      );
      add('cad_command', 92, `Commande ${normalizedCmd}`, {
        presetId: matchedPreset?.id || 'custom',
        command: normalizedCmd,
        argsText: matchedPreset?.argsText || '',
        selectionMode: matchedPreset?.selectionMode || 'pickfirst',
        outputCaptureMode: matchedPreset?.outputCaptureMode || 'created',
      });
    } else if (
      this.normalizer.hasAny(s, ['commande autocad', 'commande ', 'lancer commande', 'executer commande'])
    ) {
      add(
        'cad_command',
        78,
        'Commande AutoCAD',
        { command: quoted[0] || '' },
        quoted[0] ? undefined : 'Commande détectée mais nom exact à préciser.'
      );
    }
  }

  public pickBestIntent(
    segment: string,
    prev?: IntentMatch,
    mappings?: PromptMappingRule[],
    context: SlotExtractionContext = {}
  ): IntentMatch | null {
    const mapped = this.matchCustomSegmentMapping(segment, mappings);
    if (mapped) return mapped;
    const candidates = this.scoreIntent(segment, prev, context);
    const s = this.normalizer.normalize(segment);
    const slots = this.slotExtractor.extractAll(segment, s, context);
    return this.pickFromCandidates(segment, candidates, prev, slots);
  }
}
