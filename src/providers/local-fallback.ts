import { parseModelRef, type ModelConfig } from "../config.js";
import { fetchNoRedirect } from "../credential-fetch.js";
import type { LLMRequest, LLMResponse, Logger, Provider } from "../types.js";

function unavailable(error: unknown): boolean {
  const reason = error as Error & { cause?: { code?: string } };
  return reason?.name === "AbortError" || reason?.name === "TimeoutError"
    || /\bHTTP (?:408|429|5\d\d)\b|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|fetch failed/i.test(
      `${reason?.message ?? ""} ${reason?.cause?.code ?? ""}`,
    );
}

async function activeContext(url: string | undefined, model: string, signal?: AbortSignal): Promise<number | undefined> {
  if (!url) return;
  try {
    const timeout = AbortSignal.timeout(2500);
    const response = await fetchNoRedirect(url, {
      headers: { accept: "application/json" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return;
    const state = await response.json() as { status?: string; seenSecondsAgo?: number; models?: { id: string; loaded: boolean; activeContextLength?: number }[] };
    const age = state.seenSecondsAgo;
    if (state.status === "paused" || state.status === "offline" || typeof age !== "number" || age < 0 || age > 45) return;
    const current = state.models?.find(row => row.id === model && row.loaded)?.activeContextLength;
    if (current && Number.isSafeInteger(current) && current > 0) return current;
  } catch {
    // Older agents and temporarily unreachable catalogue endpoints have no active context.
  }
}

export async function chatWithLocalFallback(
  primary: Provider,
  request: LLMRequest,
  fallback: ModelConfig["localFallback"],
  providers: ReadonlyMap<string, Provider>,
  log: Logger,
): Promise<LLMResponse> {
  if (primary.kind !== "local" || !fallback) return primary.chat(request);
  const { provider, model } = parseModelRef(fallback.ref);
  const secondary = providers.get(provider);
  if (secondary?.kind !== "local" || secondary === primary) return primary.chat(request);

  let failure: unknown;
  try {
    const result = await primary.chat(request);
    if (result.content.trim() || result.toolCalls.length) return result;
    failure = new Error(`${primary.id} returned an empty answer`);
  } catch (error) {
    if (!unavailable(error)) throw error;
    failure = error;
  }
  if (request.signal?.aborted) throw failure;

  // Reserve room for the chat template and count serialized tool schemas and history too.
  // This is a conservative estimate, not the fallback engine's tokenizer.
  const prompt = JSON.stringify({ system: request.system, messages: request.messages, tools: request.tools });
  const promptTokens = Math.ceil(prompt.length / 3) + 384;
  const context = await activeContext(fallback.contextUrl, model, request.signal) ?? fallback.contextTokens;
  if (request.signal?.aborted) throw failure;
  const available = context - promptTokens;
  if (!Number.isSafeInteger(context) || available < Math.min(request.maxTokens ?? 4096, 256)) {
    throw new Error(`${primary.id} unavailable and the prompt exceeds the fallback context budget for ${secondary.id}`, { cause: failure });
  }
  const maxTokens = Math.min(request.maxTokens ?? 4096, available);
  log.info(`${primary.id} unavailable; retrying this model step on ${secondary.id}`);
  return secondary.chat({ ...request, model, maxTokens });
}
