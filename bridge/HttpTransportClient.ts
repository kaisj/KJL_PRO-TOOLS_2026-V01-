const isViteDev =
  typeof import.meta !== 'undefined' &&
  Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);

export const FLASK_HOST =
  typeof window !== 'undefined'
    ? isViteDev
      ? '' // Vite dev (any port): relative /api calls are proxied to Flask on port 5000
      : window.location.origin // Production: same origin as the Flask server
    : '';

export class HttpTransportClient {
  protected readonly baseHost: string;

  constructor(baseHost: string = FLASK_HOST) {
    this.baseHost = baseHost;
  }

  public describeNetworkError(err: unknown): string {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'délai de réponse dépassé';
    }
    if (err instanceof Error) return err.message;
    return String(err);
  }

  public async requestAPI<T = any>(
    endpoint: string,
    payload: Record<string, unknown> = {},
    timeoutMs: number = 120000
  ): Promise<T> {
    const url = `${this.baseHost}/api/${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      throw new Error(
        `Serveur AutoCAD local introuvable (${this.baseHost || 'origine locale'}) : ${this.describeNetworkError(err)}`
      );
    }

    try {
      if (!response.ok) {
        let detail = '';
        try {
          const raw = await response.text();
          try {
            const parsed = JSON.parse(raw);
            detail = parsed?.error || parsed?.message || raw;
          } catch {
            detail = raw;
          }
          detail = String(detail).slice(0, 400);
        } catch (err) {
          if (controller.signal.aborted) {
            throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
          }
        }
        throw new Error(`API '${endpoint}' : HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
      }

      try {
        return await response.json();
      } catch (err) {
        if (controller.signal.aborted) {
          throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
        }
        throw new Error(`API '${endpoint}' : réponse JSON invalide`);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  public async requestFileAPI(
    endpoint: string,
    payload: Record<string, unknown> = {},
    timeoutMs: number = 120000
  ): Promise<Blob> {
    const url = `${this.baseHost}/api/${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      throw new Error(
        `Serveur AutoCAD local introuvable (${this.baseHost || 'origine locale'}) : ${this.describeNetworkError(err)}`
      );
    }

    try {
      if (!response.ok) {
        let detail = '';
        try {
          const raw = await response.text();
          try {
            const parsed = JSON.parse(raw);
            detail = parsed?.error || parsed?.message || raw;
          } catch {
            detail = raw;
          }
          detail = String(detail).slice(0, 400);
        } catch (err) {
          if (controller.signal.aborted) {
            throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
          }
        }
        throw new Error(`API '${endpoint}' : HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
      }

      try {
        return await response.blob();
      } catch (err) {
        if (controller.signal.aborted) {
          throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
        }
        throw err;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  public async getJSON<T = any>(endpoint: string): Promise<T> {
    const res = await fetch(`${this.baseHost}/api/${endpoint}`, { method: 'GET' });
    if (!res.ok) throw new Error(`API '${endpoint}' : HTTP ${res.status}`);
    return res.json();
  }

  public getBaseHost(): string {
    return this.baseHost;
  }
}
