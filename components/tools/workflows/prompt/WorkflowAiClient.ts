import type { AiNlParseResponse } from './types';

export interface AiParseRequestPayload {
  prompt: string;
  activeFile?: string;
  availableLayers?: string[];
  availableBlocks?: string[];
  addValidationBeforeDestructive?: boolean;
}

export class WorkflowAiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = '/api/workflow') {
    this.baseUrl = baseUrl;
  }

  public async checkStatus(): Promise<{ available: boolean; model?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/ai_status`);
      if (!res.ok) return { available: false };
      const data = await res.json();
      return { available: Boolean(data?.available), model: data?.model };
    } catch {
      return { available: false };
    }
  }

  public async parsePrompt(payload: AiParseRequestPayload): Promise<AiNlParseResponse> {
    const res = await fetch(`${this.baseUrl}/nl_parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as AiNlParseResponse | null;
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Erreur serveur IA (${res.status})`);
    }
    return data;
  }
}
