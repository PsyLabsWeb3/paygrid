import { BrifunaError, type GenerationProvider, type ProviderTask } from "./types.js";
/** Server-side only. Creation requests are deliberately never retried. */
export class ReelMotion implements GenerationProvider {
  private readonly base = "https://backend.reelmotion.ai/api/v1";
  constructor(private key: string, private request: typeof fetch = fetch) {}
  private async call(path: string, body?: unknown) {
    let res: Response;
    try {
      res = await this.request(this.base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + this.key, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error", signal: AbortSignal.timeout(body === undefined ? 20_000 : 60_000),
      });
    } catch {
      throw new BrifunaError(503, body === undefined ? "PROVIDER_UNAVAILABLE" : "PROVIDER_SUBMISSION_UNKNOWN",
        "No se pudo confirmar la respuesta de ReelMotion.");
    }
    if (!res.ok) {
      if (res.status === 429) throw new BrifunaError(503, "PROVIDER_BUSY", "ReelMotion está ocupado; el pedido se conserva.");
      const rejected = [400, 401, 402, 403, 422].includes(res.status);
      throw new BrifunaError(503, body !== undefined && !rejected ? "PROVIDER_SUBMISSION_UNKNOWN" : "PROVIDER_REJECTED",
        "ReelMotion no pudo completar la solicitud.");
    }
    try { return (await res.json() as { data: unknown }).data; }
    catch { throw new BrifunaError(503, "PROVIDER_SUBMISSION_UNKNOWN", "La respuesta necesita conciliación."); }
  }
  async catalog() {
    const data = await this.call("/models");
    if (!Array.isArray(data)) throw new BrifunaError(503, "PROVIDER_CATALOG_INVALID", "Catálogo no disponible.");
    return data as Awaited<ReturnType<GenerationProvider["catalog"]>>;
  }
  async balance() {
    const data = await this.call("/me");
    const profile = data && typeof data === "object" && !Array.isArray(data)
      ? data as Record<string, unknown> : {};
    const tokens = profile.tokens;
    const value = tokens && typeof tokens === "object" && !Array.isArray(tokens)
      ? (tokens as Record<string, unknown>).balance
      : profile.token_balance ?? profile.tokens_balance ?? profile.balance ?? tokens;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      throw new BrifunaError(503, "PROVIDER_BALANCE_INVALID", "No se pudo confirmar el saldo de generación.");
    return value;
  }
  async create(input: Parameters<GenerationProvider["create"]>[0]) {
    return this.validateTask(await this.call("/images", input));
  }
  async task(id: string) { return this.validateTask(await this.call("/tasks/" + encodeURIComponent(id))); }
  private validateTask(data: unknown): ProviderTask {
    const task = data as ProviderTask;
    if (!task || typeof task.id !== "string" || !["queued", "processing", "completed", "failed"].includes(task.status))
      throw new BrifunaError(503, "PROVIDER_SUBMISSION_UNKNOWN", "La tarea necesita conciliación.");
    if (task.result?.url && !task.result.url.startsWith("https://"))
      throw new BrifunaError(503, "PROVIDER_RESULT_INVALID", "El archivo entregado no es válido.");
    return task;
  }
}
