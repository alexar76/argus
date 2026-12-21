import { parseModelRef, type ModelConfig } from "../config.js";
import type { LLMRequest, LLMResponse, Logger, Provider } from "../types.js";

/**
 * True when the primary provider could not take the step at all, so another model may: nothing listening, a timeout,
 * 408/429/5xx, or a market that had no offer able to take it. A 4xx such as a bad request is the request's fault and
 * would fail on the fallback too, so it is not retried there.
 */
export function cannotTakeStep(error: unknown): boolean {
  const reason = error as Error & { cause?: { code?: string } };
  const text = `${reason?.message ?? ""} ${reason?.cause?.code ?? ""}`;
  return reason?.name === "TimeoutError"
    || /^market: /.test(reason?.message ?? "")
    || /\bHTTP (?:408|429|5\d\d)\b|ECONNREFUSED|ECONNRESET|ENOTFOUND|EHOSTUNREACH|EAI_AGAIN|UND_ERR_|fetch failed/i.test(text);
}

/**
 * Runs `primary`, and when it cannot take the step runs the configured fallback model instead (ModelConfig.fallback).
 * A step marked secret, an aborted request, or a fallback that is missing or the same provider is never retried.
 */
export async function chatWithModelFallback(
  primary: Provider,
  request: LLMRequest,
  fallback: ModelConfig["fallback"],
  providers: ReadonlyMap<string, Provider>,
  log: Logger,
  run: () => Promise<LLMResponse> = () => primary.chat(request),
): Promise<LLMResponse> {
  try {
    return await run();
  } catch (error) {
    if (!fallback || request.sensitivity === "secret" || request.signal?.aborted || !cannotTakeStep(error)) throw error;
    let target: { provider: string; model: string };
    try {
      target = parseModelRef(fallback.ref);
    } catch {
      throw error;
    }
    const secondary = providers.get(target.provider);
    if (!secondary || secondary === primary) throw error;
    // A privately classified step may stay on an owner-controlled local model
    // or a marketplace that enforces ownership; it must not silently escape
    // to a separate remote API when the selected provider fails.
    if (request.sensitivity === "private" && secondary.kind !== "local" && secondary.kind !== "market") throw error;
    log.warn(`${primary.id} could not take this step (${(error as Error).message.slice(0, 200)}); using ${fallback.ref}`);
    const res = await secondary.chat({ ...request, model: target.model });
    return { ...res, servedBy: { ref: fallback.ref, pricing: fallback.pricing } };
  }
}
