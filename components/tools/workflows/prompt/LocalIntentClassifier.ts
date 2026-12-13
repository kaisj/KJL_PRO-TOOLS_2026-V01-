import type { WorkflowNodeType } from '../workflowTypes';
import type { PromptIntentKind, PromptMappingRule } from './promptMappingTypes';
import { SlotExtractor } from './SlotExtractor';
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

  public matchFullWorkflowRule(
    prompt: string,
    mappings?: PromptMappingRule[]
  ): PromptMappingRule | null {
    if (!mappings || mappings.length === 0) return null;
    const norm = this.normalizer.normalize(prompt);
    if (!norm) return null;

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
        if (sim >= 0.84 && (!best || sim > best.score)) {
          best = { rule: m, score: sim };
        }
      }
    }

    return best ? best.rule : null;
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
    };
  }

  public scoreIntent(segmentRaw: string, prev?: IntentMatch): IntentMatch[] {
    const raw = segmentRaw.trim();
    const s = this.normalizer.normalize(raw);
    const words = this.normalizer.tokenizeWords(s);
    const slots = this.slotExtractor.extractAll(raw, s);
    const {
      quoted,
      patterns,
      colorParam,
      entityTypeParam,
      layerTarget,
      blockTarget,
      transformParams,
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
      matches.push({ kind, score, label, params, warning, fuzzy });
    };

    // --- SOURCES ---
    if (
      hasAny([
        'selectionne',
        'selectionnee',
        'selection courante',
        'selection actuelle',
        'selected',
        'selection autocad',
        'ma selection',
      ])
    ) {
      add('source_select', 100, 'Sélection AutoCAD');
    } else if (fuzzyHasWord(['selectionne', 'selection', 'selected'])) {
      add('source_select', 72, 'Sélection AutoCAD', {}, undefined, true);
    }

    if (
      hasAny([
        'scanner blocs',
        'scan blocs',
        'inventaire blocs',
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
        'tout le dessin',
        'dans le dessin',
        'toutes les entites',
        'tous les blocs',
        'toutes les polylignes',
        'tous les objets',
        'query',
      ])
    ) {
      add('source_query', 90, 'Requête entités DWG', {
        layer: layerTarget || '',
        entityType: entityTypeParam || 'ALL',
        blockName:
          entityTypeParam === 'BLOCK' || hasAny(['bloc', 'blocs', 'block'])
            ? blockTarget || ''
            : '',
      });
    }

    // --- LOGIC ---
    const mentionsBlocks = hasAny(['bloc', 'blocs', 'block', 'blocks']);
    const mentionsLayer = hasAny(['calque', 'calques', 'layer', 'layers']);
    const mentionsOnly = hasAny([
      'filtrer',
      'filtre',
      'seulement',
      'uniquement',
      'contenant',
      'contient',
      'nom contient',
      'garder',
    ]);
    if (
      mentionsOnly ||
      ((mentionsBlocks || mentionsLayer) &&
        (quoted.length > 0 || patterns.length > 0) &&
        prev &&
        (prev.kind.startsWith('source_') || prev.kind === 'filter' || prev.kind === 'transform'))
    ) {
      const bp = mentionsBlocks ? blockTarget || quoted[0] || patterns[0] || '' : '';
      const lp = mentionsLayer ? layerTarget || quoted[0] || patterns[0] || '' : '';
      add(
        'filter',
        mentionsOnly ? 89 : 74,
        'Filtrer contexte',
        {
          blockPattern: bp,
          layerPattern: lp,
          entityType: entityTypeParam || (mentionsBlocks ? 'BLOCK' : 'ALL'),
        },
        !bp && !lp && mentionsBlocks ? 'Filtre blocs détecté sans motif (à compléter).' : undefined
      );
    }

    if (hasAny(['pour chaque', 'boucle', 'foreach', 'chaque calque', 'chaque bloc', 'iterer'])) {
      add('foreach', 92, 'Boucle Calque / Bloc', {
        iterateBy: mentionsBlocks ? 'block' : 'layer',
        filterPattern: quoted[0] || patterns[0] || '',
      });
    }

    if (hasAny(['condition', 'si ', ' si ', '> ', '>=', '< ', '<=', 'superieur', 'inferieur', 'egal'])) {
      let operator = 'gt';
      if (hasAny(['>=', 'au moins', 'superieur ou egal'])) operator = 'gte';
      else if (hasAny(['<=', 'au plus', 'inferieur ou egal'])) operator = 'lte';
      else if (hasAny(['<', 'inferieur', 'moins de'])) operator = 'lt';
      else if (hasAny(['=', 'egal'])) operator = 'eq';
      const numMatch = s.match(/(?:>|>=|<|<=|=|a|de)\s*(\d+)/);
      add('condition', 82, 'Condition / branche', {
        operator,
        threshold: numMatch ? Number(numMatch[1]) : 0,
        targetMetric: mentionsBlocks ? 'blocks' : mentionsLayer ? 'layers' : 'auto',
      });
    }

    if (hasAny(['validation', 'valider', 'pause', 'confirmer', 'confirmation'])) {
      add('pause', 85, 'Validation manuelle');
    }

    // --- ACTIONS ---
    if (
      hasAny([
        'modifier proprietes',
        'changer calque',
        'mettre sur calque',
        'passer sur calque',
        'affecter calque',
        'changer couleur',
        'changer type de ligne',
        'epaisseur',
        'echelle ligne',
      ]) ||
      (hasAny(['modifier', 'standardiser']) && (layerTarget || colorParam))
    ) {
      add('batch_modify', 94, 'Modifier propriétés', {
        layer: layerTarget || '',
        color: colorParam || '',
      });
    }

    if (hasAny(['creer calque', 'nouveau calque', 'standardiser calque', 'normaliser calque'])) {
      add('create_layer', 95, 'Standardiser calque', {
        layerName: layerTarget || quoted[0] || 'KJL_STANDARD',
        color: colorParam || '3',
      });
    }

    if (hasAny(['coloriser', 'colorer', 'teinter']) && (mentionsBlocks || !layerTarget)) {
      add('colorize_blocks', 95, 'Coloriser blocs', {
        color: colorParam || '30',
        blockNamesText: quoted.join(', ') || patterns.join(', ') || '',
      });
    }

    if (
      hasAny([
        'effacer surbrillance',
        'supprimer surbrillance',
        'nettoyer halo',
        'clear highlight',
        'enlever halo',
      ])
    ) {
      add('clear_highlights', 96, 'Effacer surbrillances');
    } else if (hasAny(['surbrillance', 'surligner', 'highlight', 'halo'])) {
      add('highlight_blocks', 93, 'Surbrillance blocs', {
        blockNamesText: quoted.join(', ') || patterns.join(', ') || '',
      });
    }

    if (
      hasAny([
        'calepiner',
        'calepinage',
        'repartir sur polyligne',
        'distribuer sur polyligne',
        'implanter le long',
      ])
    ) {
      add(
        'distribute_polyline',
        96,
        'Calepiner polyligne',
        this.slotExtractor.extractDistributePolylineParams(s, quoted, layerTarget)
      );
    } else if (fuzzyHasWord(['calepiner', 'calepinage'])) {
      add('distribute_polyline', 76, 'Calepiner polyligne', {}, undefined, true);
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
      add('edit_attributes', 75, 'Éditer attributs', { mode: 'renumber' }, undefined, true);
    }

    // Transform actions
    if (hasAny(['effacer', 'supprimer', 'erase', 'delete']) && !hasAny(['surbrillance', 'halo'])) {
      add('transform', 92, 'Effacer', { transformMode: 'erase', ...transformParams });
    }
    if (hasAny(['deplacer', 'move'])) {
      add('transform', 92, 'Déplacer', { transformMode: 'move', ...transformParams });
    }
    if (hasAny(['copier', 'copy', 'dupliquer'])) {
      add('transform', 92, 'Copier', { transformMode: 'copy', ...transformParams });
    }
    if (hasAny(['miroir', 'mirror'])) {
      add('transform', 92, 'Miroir', { transformMode: 'mirror', ...transformParams });
    }

    if (hasAny(['nettoyage', 'nettoyer dwg', 'nettoyer dessin', 'cleanup', 'overkill', 'audit'])) {
      add('cleanup', 88, 'Nettoyage DWG');
    }
    if (hasAny(['purger blocs', 'purge blocs', 'purge block', 'purger inutilises'])) {
      add('purge_blocks', 90, 'Purger blocs inutilisés');
    } else if (hasAny(['purger', 'purge'])) {
      add('cleanup', 84, 'Nettoyage DWG (Purge)');
    }

    const replaceMatch = raw.match(
      /remplacer\s+(?:le\s+bloc\s+|les\s+blocs\s+)?["']?([A-Za-z0-9_*?.-]+)["']?\s+par\s+["']?([A-Za-z0-9_.-]+)["']?/i
    );
    if (replaceMatch) {
      add('replace_blocks', 96, `Remplacer ${replaceMatch[1]} → ${replaceMatch[2]}`, {
        sourceBlockNamesText: replaceMatch[1],
        targetBlockName: replaceMatch[2],
      });
    } else if (hasAny(['remplacer bloc', 'replace block', 'substituer bloc'])) {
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
    if (hasAny(['zoom', 'cadrer', 'centrer vue'])) {
      add('zoom', 86, 'Zoom AutoCAD');
    }
    if (
      hasAny([
        'export excel',
        'vers excel',
        'exporter excel',
        'exporter en excel',
        'excel',
        'csv',
        'export coordonnees',
        'exporter coordonnees',
      ])
    ) {
      add('export', 96, 'Export Excel/CSV', {
        format: s.includes('csv') ? 'csv' : 'xlsx',
        exportProfile: hasAny(['coordonne', 'x y', 'xyz', 'point', 'points'])
          ? 'coordinates'
          : 'auto',
      });
    } else if (fuzzyHasWord(['exporter', 'export', 'excel'])) {
      add('export', 74, 'Export Excel/CSV', { format: 'xlsx', exportProfile: 'auto' }, undefined, true);
    }

    if (hasAny(['tableau autocad', 'table autocad', 'cad table', 'inserer tableau', 'creer tableau'])) {
      add('cad_table', 88, 'Tableau AutoCAD');
    }
    if (hasAny(['bilan', 'resume', 'rapport', 'synthese'])) {
      add('summary', 76, 'Bilan & synthèse');
    }
    if (hasAny(['mleader', 'mleaders', 'synchroniser metre', 'calculer metre', 'metre'])) {
      add('takeoff', s.includes('mleader') ? 92 : 80, 'Métré & MLeaders', {
        layerName: layerTarget || '',
        syncMLeaders: !s.includes('sans mleader'),
      });
    }

    // Context heuristics
    if (
      !matches.some((m) => m.kind === 'filter') &&
      mentionsBlocks &&
      (quoted.length > 0 || patterns.length > 0) &&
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
    mappings?: PromptMappingRule[]
  ): IntentMatch | null {
    const mapped = this.matchCustomSegmentMapping(segment, mappings);
    if (mapped) return mapped;
    const candidates = this.scoreIntent(segment, prev);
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
        this.normalizer.normalize(segment).length < 34 &&
        (this.normalizer.extractQuoted(segment).length > 0 ||
          /bloc|block|layer|calque/.test(this.normalizer.normalize(segment)))
      ) {
        return refinement;
      }
    }
    return candidates[0];
  }
}
