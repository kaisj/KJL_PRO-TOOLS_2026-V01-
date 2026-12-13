import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const VALID_NODE_TYPES = [
  'source_query_entities',
  'source_select_cad',
  'source_scan_blocks',
  'source_fetch_layers',
  'source_manual_handles',
  'action_batch_modify',
  'action_create_layer',
  'action_colorize_blocks',
  'action_highlight_blocks',
  'action_clear_highlights',
  'action_drawing_cleanup',
  'action_purge_blocks',
  'action_replace_blocks',
  'action_transform_handles',
  'action_cad_command',
  'action_cad_script',
  'action_distribute_polyline',
  'action_sync_takeoff_mleaders',
  'action_edit_attributes',
  'logic_condition',
  'logic_filter',
  'logic_pause',
  'logic_foreach',
  'output_zoom_entities',
  'output_export_excel',
  'output_summary_report',
  'output_cad_table',
] as const;

type ValidNodeType = (typeof VALID_NODE_TYPES)[number];

const ALLOWED_NODE_SET = new Set<string>(VALID_NODE_TYPES);
const GEMINI_MODEL = 'gemini-4-hydrogen';

function resolveGeminiApiKey(): string {
  const fromEnv = String(process.env.GEMINI_API_KEY || '').trim();
  if (fromEnv && fromEnv !== 'PLACEHOLDER_API_KEY') {
    return fromEnv;
  }

  for (const envFile of ['.env.local', '.env']) {
    try {
      const fullPath = path.resolve(process.cwd(), envFile);
      if (!fs.existsSync(fullPath)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const k = line.slice(0, eqIdx).trim();
        if (k !== 'GEMINI_API_KEY') continue;
        const v = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (v && v !== 'PLACEHOLDER_API_KEY') {
          return v;
        }
      }
    } catch {
      // ignore local file read errors
    }
  }
  return '';
}

const WORKFLOW_SYSTEM_INSTRUCTION = `Tu es un architecte d'automatisation AutoCAD expert pour l'outil "KJL Pro Tools 2026 - Workflows Studio".
Ta mission est de traduire une intention ou une séquence en langage naturel (français ou anglais, parfois avec jargon AutoCAD ou raccourcis) en un pipeline nodal structuré et exécutable.

Catalogue strict des 27 nodeType autorisés et leurs clés de config utiles :
SOURCES:
- source_query_entities: lire des entités du DWG. Config: layer (string, accepte * et "ou"), entityType ('ALL'|'BLOCK'|'POLYLINE'|'LINE'|'CIRCLE'|'ARC'|'TEXT'|'HATCH'|'DIMENSION'|'MLEADER'), blockName (string, accepte *), maxResults (number, défaut 500)
- source_select_cad: sélection interactive courante dans AutoCAD. Config: {}
- source_scan_blocks: inventaire complet des blocs du dessin. Config: includeXrefs (boolean)
- source_fetch_layers: lire les calques et métrés. Config: includeTakeoff (boolean), unitScale (number)
- source_manual_handles: injecter une liste de handles explicites. Config: handlesText (string)

LOGIQUE:
- logic_filter: filtrer le flux. Config: layerPattern (string, accepte * ou "A ou B"), blockPattern (string, accepte * ou "PT*"), entityType ('ALL'|'BLOCK'|'POLYLINE'|'LINE'|'TEXT'), minBlockCount (number)
- logic_condition: branche Oui/Non. Config: operator ('gt'|'gte'|'eq'|'lt'|'lte'), threshold (number), targetMetric ('auto'|'handles'|'blocks'|'layers')
- logic_foreach: boucle par calque ou bloc. Config: iterateBy ('layer'|'block'), filterPattern (string), maxIterations (number)
- logic_pause: validation manuelle humaine avant une action risquée. Config: prompt (string)

ACTIONS:
- action_batch_modify: modifier calque/couleur/type de ligne/épaisseur des entités du flux. Config: layer (string), color (string ACI 1..255 ou '#RRGGBB'), newLayerColor (string), linetype (string), lineweight (string), linetypeScale (string)
- action_create_layer: créer ou standardiser un calque. Config: layerName (string), color (string), linetype (string), isLocked (boolean), isFrozen (boolean), visible (boolean), isPlottable (boolean)
- action_colorize_blocks: coloriser des blocs. Config: color (string), blockNamesText (string)
- action_highlight_blocks: mettre en surbrillance des blocs. Config: blockNamesText (string), paddingPercent (number), transparency (number), fillHatch (boolean)
- action_clear_highlights: effacer les surbrillances KJL_HIGHLIGHT. Config: {}
- action_drawing_cleanup: nettoyage complet (audit/overkill/purge). Config: audit (boolean), fixErrors (boolean), overkill (boolean), purge (boolean), purgeEmpty (boolean), tolerance (number)
- action_purge_blocks: purger les définitions de blocs inutilisées. Config: previewOnly (boolean)
- action_replace_blocks: remplacer des blocs source par un bloc cible. Config: sourceBlockNamesText (string), targetBlockName (string), scope ('all_layouts'|'model_only'), preserveLayer (boolean), preserveRotation (boolean), preserveScale (boolean), preserveAttributes (boolean), purgeOldBlocks (boolean)
- action_transform_handles: transformation paramétrique. Config: transformMode ('copy'|'move'|'mirror'|'erase'), dx (number), dy (number), dz (number), copyCount (number), axisP1X (number), axisP1Y (number), axisP2X (number), axisP2Y (number), eraseSource (boolean)
- action_cad_command: commande AutoCAD / alias. Config: command (string ex: '_.ROTATE', '_.SCALE', '_.JOIN', '_.EXPLODE', '_.OVERKILL', '_.-PURGE', '_.QSAVE'), argsText (string avec sauts de ligne, <ENTER>, <SELECTION>, {{layer}}), selectionMode ('pickfirst'|'none'), outputCaptureMode ('created'|'modified'|'merged'|'upstream')
- action_cad_script: script multi-lignes / LISP. Config: scriptText (string), selectionMode ('pickfirst'|'none'), outputCaptureMode ('created'|'modified'|'merged'|'upstream')
- action_distribute_polyline: calepiner/implanter un bloc le long d'une polyligne. Config: blockName (string), layer (string), mode ('fixed_step'|'equal_division'|'segment_midpoints'), step (number), count (number), scale (number), alignTangent (boolean), autoNumber (boolean), attrTag (string), startNumber (number), numberPrefix (string)
- action_sync_takeoff_mleaders: calculer le métré par calque et synchroniser MLeaders. Config: unitScale (number), layerName (string), syncMLeaders (boolean)
- action_edit_attributes: modifier/renuméroter les attributs de blocs. Config: mode ('renumber'|'set'|'prefix_suffix'), attributeTag (string), value (string), prefix (string), suffix (string), startNumber (number), step (number), padDigits (number), sortMode ('left_right'|'top_bottom'|'none')

SORTIES:
- output_zoom_entities: zoomer dans AutoCAD sur les objets du flux. Config: bringToFront (boolean)
- output_cad_table: insérer un tableau natif AutoCAD. Config: title (string), headerName (string), headerCount (string), headerType (string)
- output_export_excel: exporter en Excel/CSV. Config: format ('xlsx'|'csv'), exportProfile ('auto'|'coordinates'), filePrefix (string)
- output_summary_report: bilan / synthèse dans le journal. Config: title (string)

Règles métier importantes :
1. Toujours commencer par au moins une source (source_query_entities, source_select_cad, source_scan_blocks ou source_fetch_layers) si une action/filtre/sortie en dépend.
2. Si l'utilisateur demande "tous les X" ou "dans le dessin" ou "sur le calque Y", préférer source_query_entities avec layer/entityType/blockName configurés. Si "sélection", utiliser source_select_cad.
3. Si une action est destructive (erase, purge, overkill, replace_blocks) et que addValidationBeforeDestructive est vrai, insérer logic_pause juste avant l'action risquée.
4. Extraire tous les paramètres numériques et noms mentionnés (calques, blocs, motifs * ou "ou", couleurs ACI: rouge=1, jaune=2, vert=3, cyan=4, bleu=5, magenta=6, blanc=7, gris=8, orange=30, déplacements DX/DY, nombre de copies, préfixes, pas de calepinage, format xlsx/csv).
5. Proposer distillationKeywords: 2 à 6 mots-clés normalisés (sans valeurs spécifiques si possible, ou forme canonique courte) permettant de mémoriser ce type d'intention pour les prochaines commandes locales.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    workflowName: { type: Type.STRING },
    description: { type: Type.STRING },
    confidence: { type: Type.NUMBER },
    reasoning: { type: Type.STRING },
    distillationKeywords: { type: Type.STRING },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nodeType: {
            type: Type.STRING,
            enum: [...VALID_NODE_TYPES],
          },
          label: { type: Type.STRING },
          sourcePort: {
            type: Type.STRING,
            enum: ['out', 'true', 'false'],
          },
          connectFromStepIndex: { type: Type.NUMBER },
          configEntries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                key: { type: Type.STRING },
                value: { type: Type.STRING },
                valueType: {
                  type: Type.STRING,
                  enum: ['string', 'number', 'boolean'],
                },
              },
              required: ['key', 'value', 'valueType'],
            },
          },
        },
        required: ['nodeType', 'label', 'configEntries'],
      },
    },
  },
  required: [
    'workflowName',
    'description',
    'confidence',
    'reasoning',
    'distillationKeywords',
    'steps',
  ],
};

function parseConfigEntries(
  entries?: Array<{ key?: string; value?: string; valueType?: string }>
): Record<string, any> {
  const out: Record<string, any> = {};
  if (!Array.isArray(entries)) return out;
  for (const item of entries) {
    const key = String(item?.key || '').trim();
    if (!key) continue;
    const rawVal = item?.value ?? '';
    const vType = item?.valueType || 'string';
    if (vType === 'number') {
      const n = Number(String(rawVal).replace(',', '.'));
      if (Number.isFinite(n)) out[key] = n;
    } else if (vType === 'boolean') {
      const low = String(rawVal).trim().toLowerCase();
      out[key] = low === 'true' || low === '1' || low === 'oui' || low === 'yes';
    } else {
      out[key] = String(rawVal);
    }
  }
  return out;
}

async function generateWithRetry(
  ai: GoogleGenAI,
  userContent: string,
  maxRetries = 2
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: userContent,
        config: {
          systemInstruction: WORKFLOW_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      });
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status ?? err?.code ?? 0);
      const isTransient = status === 429 || status === 500 || status === 503;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/workflow/ai_status', (_req: Request, res: Response) => {
  const apiKey = resolveGeminiApiKey();
  res.json({
    success: true,
    available: Boolean(apiKey),
    model: GEMINI_MODEL,
  });
});

app.post('/api/workflow/nl_parse', async (req: Request, res: Response) => {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    res.status(503).json({
      success: false,
      code: 'AI_NOT_CONFIGURED',
      error:
        'Clé Gemini serveur (GEMINI_API_KEY) non configurée. Le moteur local déterministe et vos règles mémorisées restent utilisables.',
    });
    return;
  }

  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({
      success: false,
      code: 'INVALID_PROMPT',
      error: 'La commande texte est vide.',
    });
    return;
  }
  if (prompt.length > 2500) {
    res.status(400).json({
      success: false,
      code: 'PROMPT_TOO_LONG',
      error: 'La commande dépasse la limite autorisée (2500 caractères).',
    });
    return;
  }

  const activeFile = String(req.body?.activeFile || '').trim();
  const availableLayers = Array.isArray(req.body?.availableLayers)
    ? req.body.availableLayers.slice(0, 40).map(String)
    : [];
  const availableBlocks = Array.isArray(req.body?.availableBlocks)
    ? req.body.availableBlocks.slice(0, 40).map(String)
    : [];
  const addValidationBeforeDestructive = Boolean(
    req.body?.addValidationBeforeDestructive ?? true
  );

  const contextLines = [
    `Demande utilisateur : """${prompt}"""`,
    `addValidationBeforeDestructive : ${addValidationBeforeDestructive}`,
    activeFile ? `Fichier DWG actif : ${activeFile}` : '',
    availableLayers.length > 0
      ? `Calques disponibles (extrait) : ${availableLayers.join(', ')}`
      : '',
    availableBlocks.length > 0
      ? `Blocs disponibles (extrait) : ${availableBlocks.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const response = await generateWithRetry(ai, contextLines);
    const rawText = response.text || '';
    if (!rawText.trim()) {
      res.status(502).json({
        success: false,
        code: 'EMPTY_AI_RESPONSE',
        error: 'Le modèle Gemini a renvoyé une réponse vide.',
      });
      return;
    }

    const parsed = JSON.parse(rawText);
    const rawSteps = Array.isArray(parsed?.steps) ? parsed.steps : [];
    const steps = rawSteps
      .filter((st: any) => st && ALLOWED_NODE_SET.has(String(st.nodeType)))
      .map((st: any) => ({
        nodeType: String(st.nodeType) as ValidNodeType,
        label: String(st.label || '').trim(),
        sourcePort:
          st.sourcePort === 'true' || st.sourcePort === 'false'
            ? (st.sourcePort as 'true' | 'false')
            : ('out' as const),
        connectFromStepIndex:
          typeof st.connectFromStepIndex === 'number'
            ? st.connectFromStepIndex
            : undefined,
        config: parseConfigEntries(st.configEntries),
      }));

    if (steps.length === 0) {
      res.status(422).json({
        success: false,
        code: 'NO_VALID_STEPS',
        error: "L'IA n'a pu extraire aucune étape valide du catalogue KJL.",
      });
      return;
    }

    const confidenceNum = Number(parsed?.confidence);
    const confidence = Number.isFinite(confidenceNum)
      ? Math.max(0.1, Math.min(1, confidenceNum))
      : 0.85;

    res.json({
      success: true,
      model: GEMINI_MODEL,
      workflowName: String(parsed?.workflowName || 'Workflow généré par IA').trim(),
      description: String(parsed?.description || '').trim(),
      confidence,
      reasoning: String(parsed?.reasoning || '').trim(),
      distillationKeywords: String(parsed?.distillationKeywords || '').trim(),
      steps,
    });
  } catch (err: any) {
    const status = Number(err?.status ?? err?.code ?? 500);
    const httpStatus = status >= 400 && status < 600 ? status : 500;
    const message =
      err instanceof Error ? err.message : 'Erreur inattendue lors de l’appel Gemini.';
    res.status(httpStatus).json({
      success: false,
      code: status === 429 ? 'RATE_LIMITED' : 'AI_UPSTREAM_ERROR',
      error: `Échec Gemini (${httpStatus}) : ${message}`,
    });
  }
});

const AI_PORT = Number(process.env.KJL_AI_PORT || 5001);
app.listen(AI_PORT, '127.0.0.1', () => {
  console.log(`[WorkflowAI] Serveur Gemini prêt sur http://127.0.0.1:${AI_PORT} (${GEMINI_MODEL})`);
});
