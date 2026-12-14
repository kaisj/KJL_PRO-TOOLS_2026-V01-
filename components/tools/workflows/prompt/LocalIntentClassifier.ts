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
        const sim = this.normalizer.tokenSimilarity(norm, cand);
        const structSim =
          maskedPromptCount >= 4
            ? this.normalizer.tokenSimilarity(maskedPrompt, this.maskParameterTokens(cand))
            : 0;
        const effectiveScore = Math.max(sim, structSim >= 0.9 ? structSim * 0.95 : 0);
        if (effectiveScore >= 0.8 && (!best || effectiveScore > best.score)) {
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

    return steps.map((step) => {
      const cfg = { ...(step.config || {}) };
      if (step.nodeType === 'source_query_entities') {
        if (slots.sourceLayerTarget || slots.layerTarget) {
          cfg.layer = slots.sourceLayerTarget || slots.layerTarget;
        }
        if (slots.blockTarget) cfg.blockName = slots.blockTarget;
        if (slots.entityTypeParam) cfg.entityType = slots.entityTypeParam;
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
      } else if (step.nodeType === 'action_colorize_blocks') {
        if (slots.colorParam) cfg.color = slots.colorParam;
        if (slots.blockTarget) cfg.blockNamesText = slots.blockTarget;
      } else if (step.nodeType === 'action_highlight_blocks') {
        if (slots.blockTarget) cfg.blockNamesText = slots.blockTarget;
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
    let extra: Record<string, any> = {};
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
      params: Record<string, any> = {},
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
      const selFilters: Record<string, any> = {};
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

    if (
      (hasAny(['coloriser', 'colorer', 'teinter', 'colorier']) ||
        fuzzyHasWord(['coloriser', 'colorier', 'colorer'])) &&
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
        !hasAny(['coloriser', 'colorer', 'teinter', 'colorier'])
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
      ])
    ) {
      add('clear_highlights', 97, 'Effacer surbrillances');
    } else if (hasAny(['surbrillance', 'surligner', 'highlight', 'halo', 'mettre en evidence'])) {
      add('highlight_blocks', 94, 'Surbrillance blocs', {
        blockNamesText: quoted.join(', ') || patterns.join(', ') || blockTarget || '',
        ...(highlightParams.paddingPercent !== undefined
          ? { paddingPercent: highlightParams.paddingPercent }
          : {}),
        ...(highlightParams.transparency !== undefined
          ? { transparency: highlightParams.transparency }
          : {}),
      });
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

    // CAD command / aliases
    this.scoreCadCommandAliases(raw, s, quoted, add);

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

    if (hasAny(['tableau autocad', 'table autocad', 'cad table', 'inserer tableau', 'creer tableau', 'tableau metre', 'tableau de metre'])) {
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
      ['source_select', 'source_query', 'source_scan_blocks'].includes(prev.kind)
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
      params?: Record<string, any>,
      warning?: string
    ) => void
  ): void {
    const angleMatch = s.match(/(?:rotation|rotate|pivoter|tourner)\s*(?:de)?\s*(-?\d+(?:[.,]\d+)?)/);
    const scaleMatch = s.match(/(?:echelle|scale|agrandir|reduire)\s*(?:de|x)?\s*(\d+(?:[.,]\d+)?)/);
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
      ro: {
        command: '_.ROTATE',
        argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`,
        selectionMode: 'pickfirst',
      },
      rotate: {
        command: '_.ROTATE',
        argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`,
        selectionMode: 'pickfirst',
      },
      rotation: {
        command: '_.ROTATE',
        argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`,
        selectionMode: 'pickfirst',
      },
      pivoter: {
        command: '_.ROTATE',
        argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`,
        selectionMode: 'pickfirst',
      },
      ec: {
        command: '_.SCALE',
        argsText: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}`,
        selectionMode: 'pickfirst',
      },
      scale: {
        command: '_.SCALE',
        argsText: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}`,
        selectionMode: 'pickfirst',
      },
      x: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
      explode: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
      exploser: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
      decomposer: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
      j: { command: '_.JOIN', selectionMode: 'pickfirst' },
      join: { command: '_.JOIN', selectionMode: 'pickfirst' },
      joindre: { command: '_.JOIN', selectionMode: 'pickfirst' },
      pe: {
        command: '_.PEDIT',
        argsText: 'M\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>',
        selectionMode: 'pickfirst',
      },
      flatten: { command: '_.FLATTEN', selectionMode: 'pickfirst' },
      aplatir: { command: '_.FLATTEN', selectionMode: 'pickfirst' },
      burst: { command: '_.BURST', selectionMode: 'pickfirst' },
      rea: { command: '_.REGENALL', selectionMode: 'none' },
      regenall: { command: '_.REGENALL', selectionMode: 'none' },
      qsave: { command: '_.QSAVE', selectionMode: 'none' },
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
    } else if (/^_\.?-?[A-Z0-9-]+$/i.test(raw)) {
      add('cad_command', 90, `Commande ${raw.toUpperCase()}`, {
        command: raw.toUpperCase(),
        argsText: '',
        selectionMode: 'pickfirst',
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
