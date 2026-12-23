import { getErrorMessage, getErrorStatus } from './utils/errors';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  defaultNodeDescriptorRegistry,
  NodeDescriptorRegistry,
} from './components/tools/workflows/registry/NodeDescriptorRegistry';
import type { WorkflowNodeType } from './components/tools/workflows/workflowTypes';

export class AiServiceError extends Error {
  public readonly httpStatus: number;
  public readonly code: string;

  constructor(message: string, httpStatus: number, code: string) {
    super(message);
    this.name = new.target.name;
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export class AiValidationError extends AiServiceError {
  constructor(message: string, code: 'INVALID_PROMPT' | 'PROMPT_TOO_LONG' = 'INVALID_PROMPT') {
    super(message, 400, code);
  }
}

export class AiNotConfiguredError extends AiServiceError {
  constructor(
    message = 'Clé Gemini serveur (GEMINI_API_KEY) non configurée. Le moteur local déterministe et vos règles mémorisées restent utilisables.'
  ) {
    super(message, 503, 'AI_NOT_CONFIGURED');
  }
}

export class AiEmptyResponseError extends AiServiceError {
  constructor(message = 'Le modèle Gemini a renvoyé une réponse vide.') {
    super(message, 502, 'EMPTY_AI_RESPONSE');
  }
}

export class AiNoValidStepsError extends AiServiceError {
  constructor(message = "L'IA n'a pu extraire aucune étape valide du catalogue KJL.") {
    super(message, 422, 'NO_VALID_STEPS');
  }
}

export class AiUpstreamError extends AiServiceError {
  constructor(status: number, message: string) {
    const httpStatus = status >= 400 && status < 600 ? status : 500;
    const code = status === 429 ? 'RATE_LIMITED' : 'AI_UPSTREAM_ERROR';
    super(`Échec Gemini (${httpStatus}) : ${message}`, httpStatus, code);
  }
}

const VALID_NODE_TYPES = defaultNodeDescriptorRegistry.getAllNodeTypes();

type ValidNodeType = WorkflowNodeType;

export class GeminiConfigProvider {
  public readonly modelName = 'gemini-4-hydrogen';

  public resolveApiKey(): string {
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
}

export interface ParsedAiStep {
  nodeType: ValidNodeType;
  label: string;
  sourcePort: 'out' | 'true' | 'false';
  connectFromStepIndex?: number;
  config: Record<string, unknown>;
}

export class WorkflowSchemaPromptBuilder {
  private readonly registry: NodeDescriptorRegistry;
  private readonly allowedNodeSet: Set<string>;
  public readonly systemInstruction: string;
  public readonly responseSchema: Record<string, unknown>;

  constructor(registry: NodeDescriptorRegistry = defaultNodeDescriptorRegistry) {
    this.registry = registry;
    const nodeTypes = this.registry.getAllNodeTypes();
    this.allowedNodeSet = new Set<string>(nodeTypes);
    this.systemInstruction = `Tu es un architecte d'automatisation AutoCAD expert pour l'outil "KJL Pro Tools 2026 - Workflows Studio".
Ta mission est de traduire une intention ou une séquence en langage naturel (français ou anglais, parfois avec jargon AutoCAD ou raccourcis) en un pipeline nodal structuré et exécutable.

Catalogue strict des ${nodeTypes.length} nodeType autorisés et leurs clés de config utiles :
${this.registry.buildAiCatalogPromptSection()}

Règles métier importantes :
1. Toujours commencer par au moins une source (source_query_entities, source_select_cad, source_scan_blocks ou source_fetch_layers) si une action/filtre/sortie en dépend.
2. Si l'utilisateur demande "tous les X" ou "dans le dessin" ou "sur le calque Y", préférer source_query_entities avec layer/entityType/blockName configurés. Si "sélection", utiliser source_select_cad.
3. Si une action est destructive (erase, purge, overkill, replace_blocks) et que addValidationBeforeDestructive est vrai, insérer logic_pause juste avant l'action risquée.
4. Extraire tous les paramètres numériques et noms mentionnés (calques, blocs, motifs * ou "ou", couleurs ACI: rouge=1, jaune=2, vert=3, cyan=4, bleu=5, magenta=6, blanc=7, gris=8, orange=30, déplacements DX/DY, nombre de copies, préfixes, pas de calepinage, format xlsx/csv).
5. Proposer distillationKeywords: 2 à 6 mots-clés normalisés (sans valeurs spécifiques si possible, ou forme canonique courte) permettant de mémoriser ce type d'intention pour les prochaines commandes locales.`;

    this.responseSchema = {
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
                enum: [...nodeTypes],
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
  }

  public buildUserContext(params: {
    prompt: string;
    addValidationBeforeDestructive: boolean;
    activeFile: string;
    availableLayers: string[];
    availableBlocks: string[];
  }): string {
    return [
      `Demande utilisateur : """${params.prompt}"""`,
      `addValidationBeforeDestructive : ${params.addValidationBeforeDestructive}`,
      params.activeFile ? `Fichier DWG actif : ${params.activeFile}` : '',
      params.availableLayers.length > 0
        ? `Calques disponibles (extrait) : ${params.availableLayers.join(', ')}`
        : '',
      params.availableBlocks.length > 0
        ? `Blocs disponibles (extrait) : ${params.availableBlocks.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  public parseConfigEntries(
    entries?: Array<{ key?: string; value?: string; valueType?: string }>
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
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

  public normalizeParsedOutput(parsed: unknown): {
    workflowName: string;
    description: string;
    confidence: number;
    reasoning: string;
    distillationKeywords: string;
    steps: ParsedAiStep[];
  } {
    const root =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const rawSteps: unknown[] = Array.isArray(root.steps) ? root.steps : [];
    const steps: ParsedAiStep[] = rawSteps
      .filter(
        (st): st is Record<string, unknown> =>
          Boolean(st) &&
          typeof st === 'object' &&
          this.allowedNodeSet.has(String((st as Record<string, unknown>).nodeType))
      )
      .map((st) => ({
        nodeType: String(st.nodeType) as ValidNodeType,
        label: String(st.label || '').trim(),
        sourcePort:
          st.sourcePort === 'true' || st.sourcePort === 'false'
            ? (st.sourcePort as 'true' | 'false')
            : ('out' as const),
        connectFromStepIndex:
          typeof st.connectFromStepIndex === 'number' ? st.connectFromStepIndex : undefined,
        config: this.parseConfigEntries(
          Array.isArray(st.configEntries)
            ? (st.configEntries as Array<{ key?: string; value?: string; valueType?: string }>)
            : undefined
        ),
      }));

    const confidenceNum = Number(root.confidence);
    const confidence = Number.isFinite(confidenceNum)
      ? Math.max(0.1, Math.min(1, confidenceNum))
      : 0.85;

    return {
      workflowName: String(root.workflowName || 'Workflow généré par IA').trim(),
      description: String(root.description || '').trim(),
      confidence,
      reasoning: String(root.reasoning || '').trim(),
      distillationKeywords: String(root.distillationKeywords || '').trim(),
      steps,
    };
  }
}

export class GeminiWorkflowService {
  private readonly configProvider: GeminiConfigProvider;
  private readonly promptBuilder: WorkflowSchemaPromptBuilder;
  private cachedApiKey = '';
  private cachedClient: GoogleGenAI | null = null;

  constructor(
    configProvider: GeminiConfigProvider = new GeminiConfigProvider(),
    promptBuilder: WorkflowSchemaPromptBuilder = new WorkflowSchemaPromptBuilder()
  ) {
    this.configProvider = configProvider;
    this.promptBuilder = promptBuilder;
  }

  private getClient(apiKey: string): GoogleGenAI {
    if (!this.cachedClient || this.cachedApiKey !== apiKey) {
      this.cachedApiKey = apiKey;
      this.cachedClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return this.cachedClient;
  }

  public getStatus(): { available: boolean; model: string } {
    return {
      available: Boolean(this.configProvider.resolveApiKey()),
      model: this.configProvider.modelName,
    };
  }

  public async parseNaturalLanguageWorkflow(params: {
    prompt: string;
    addValidationBeforeDestructive: boolean;
    activeFile: string;
    availableLayers: string[];
    availableBlocks: string[];
  }) {
    const apiKey = this.configProvider.resolveApiKey();
    if (!apiKey) {
      throw new AiNotConfiguredError();
    }

    const ai = this.getClient(apiKey);
    const userContent = this.promptBuilder.buildUserContext(params);
    const response = await this.generateWithRetry(ai, userContent);
    const rawText = response.text || '';
    if (!rawText.trim()) {
      throw new AiEmptyResponseError();
    }

    const parsed = JSON.parse(rawText);
    const normalized = this.promptBuilder.normalizeParsedOutput(parsed);
    if (normalized.steps.length === 0) {
      throw new AiNoValidStepsError();
    }

    return {
      success: true,
      model: this.configProvider.modelName,
      ...normalized,
    };
  }

  private async generateWithRetry(ai: GoogleGenAI, userContent: string, maxRetries = 2) {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await ai.models.generateContent({
          model: this.configProvider.modelName,
          contents: userContent,
          config: {
            systemInstruction: this.promptBuilder.systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: this.promptBuilder.responseSchema,
          },
        });
      } catch (err) {
        lastErr = err;
        const status = getErrorStatus(err);
        const isTransient = status === 429 || status === 500 || status === 503;
        if (!isTransient || attempt === maxRetries) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
}

export class WorkflowAiServer {
  private readonly app: Express;
  private readonly service: GeminiWorkflowService;

  constructor(service: GeminiWorkflowService = new GeminiWorkflowService()) {
    this.app = express();
    this.service = service;
    this.configureRoutes();
    this.configureErrorHandler();
  }

  private configureRoutes(): void {
    this.app.use(express.json({ limit: '1mb' }));

    this.app.get('/api/workflow/ai_status', (_req: Request, res: Response) => {
      const st = this.service.getStatus();
      res.json({
        success: true,
        available: st.available,
        model: st.model,
      });
    });

    this.app.post(
      '/api/workflow/nl_parse',
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const prompt = String(req.body?.prompt || '').trim();
          if (!prompt) {
            throw new AiValidationError('La commande texte est vide.', 'INVALID_PROMPT');
          }
          if (prompt.length > 2500) {
            throw new AiValidationError(
              'La commande dépasse la limite autorisée (2500 caractères).',
              'PROMPT_TOO_LONG'
            );
          }

          const result = await this.service.parseNaturalLanguageWorkflow({
            prompt,
            activeFile: String(req.body?.activeFile || '').trim(),
            availableLayers: Array.isArray(req.body?.availableLayers)
              ? req.body.availableLayers.slice(0, 40).map(String)
              : [],
            availableBlocks: Array.isArray(req.body?.availableBlocks)
              ? req.body.availableBlocks.slice(0, 40).map(String)
              : [],
            addValidationBeforeDestructive: Boolean(
              req.body?.addValidationBeforeDestructive ?? true
            ),
          });
          res.json(result);
        } catch (err: unknown) {
          next(err);
        }
      }
    );
  }

  private configureErrorHandler(): void {
    this.app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AiServiceError) {
        res.status(err.httpStatus).json({
          success: false,
          code: err.code,
          error: getErrorMessage(err),
        });
        return;
      }

      const raw = err as { status?: number | string; code?: number | string; message?: string };
      const status = Number(raw?.status ?? raw?.code ?? 500);
      const message =
        err instanceof Error ? getErrorMessage(err) : 'Erreur inattendue lors de l’appel Gemini.';
      const wrapped = new AiUpstreamError(status, message);
      res.status(wrapped.httpStatus).json({
        success: false,
        code: wrapped.code,
        error: wrapped.message,
      });
    });
  }

  public getApp(): Express {
    return this.app;
  }

  public start(port: number): void {
    const model = this.service.getStatus().model;
    this.app.listen(port, '127.0.0.1', () => {
      console.log(`[WorkflowAI] Serveur Gemini prêt sur http://127.0.0.1:${port} (${model})`);
    });
  }
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  const AI_PORT = Number(process.env.KJL_AI_PORT || 5001);
  const workflowAiServer = new WorkflowAiServer();
  workflowAiServer.start(AI_PORT);
}
