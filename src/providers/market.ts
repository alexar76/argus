import { setTimeout as delay } from "node:timers/promises";
import { fetchNoRedirect } from "../credential-fetch.js";
import type { LLMRequest, LLMResponse, Logger, Provider, ProviderKind } from "../types.js";
import { OutcomeLedger, structuralOutcome } from "./model-outcomes.js";
import { type Offer, type Sensitivity, type Step, rankOffers } from "./market-selector.js";
import { ModelHttpError, type ModelUsageSink } from "./model-usage.js";
import { OpenAICompatProvider } from "./openai.js";

/** `market` in argus.config.json: how ARGUS buys models on the market. All optional. */
export interface MarketConfig {
  /** Read the operator's trusted provider IDs at the configured relay before routing a model step. */
  managedTrust?: boolean;
  /** DYNAMIS provider ids that are the owner's own GPUs: the only ones private data may go to. */
  ownProviders?: string[];
  /** What a step's data is when the runtime does not say (default "public"). */
  sensitivity?: Sensitivity;
  /** Share of public steps that try a hardly tried model (default 0.05; 0 turns exploration off). */
  explore?: number;
  /** Most a single call may cost, USD (default 0.05). */
  maxUsdPerCall?: number;
  /** When no model is connected (no key, no local engine answering), use the DYNAMIS market (default true). */
  fallback?: boolean;
  /** The market's address for that fallback (default https://dynamis.modelmarket.dev, or ARGUS_MARKET_URL). */
  url?: string;
  /** Maximum model requests per step (default 4), including at most one retry in managed-trust mode. */
  attempts?: number;
}

const OFFERS_TTL_MS = 20_000;
const TRUSTED_TIMEOUT_MS = 240_000;
const TRUSTED_MIN_TIMEOUT_MS = 90_000;
const RETRY_HTTP_STATUS = new Set([408, 429, 502, 503, 504]);
const RETRY_NETWORK_CODES = new Set(["ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ETIMEDOUT", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);
const RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 5_000;

function retryDelay(error: unknown): number | undefined {
  if (error instanceof ModelHttpError) {
    if (!RETRY_HTTP_STATUS.has(error.status)) return;
    if (!error.retryAfter) return RETRY_DELAY_MS;
    const wait = /^\d+$/.test(error.retryAfter) ? Number(error.retryAfter) * 1000 : Date.parse(error.retryAfter) - Date.now();
    if (Number.isNaN(wait)) return RETRY_DELAY_MS;
    return wait <= MAX_RETRY_DELAY_MS ? Math.max(RETRY_DELAY_MS, wait) : undefined;
  }
  if (error instanceof Error && error.name === "TimeoutError") return RETRY_DELAY_MS;
  const code = (error as { cause?: { code?: string } } | undefined)?.cause?.code;
  if (typeof code === "string" && RETRY_NETWORK_CODES.has(code)) return RETRY_DELAY_MS;
}

/** Every chat or embeddings model on every online, unreserved DYNAMIS provider, as offers. */
export function offersFromProviders(body: unknown, own: ReadonlySet<string>, paymentsOff = false): Offer[] {
  const rows = (body as { providers?: unknown[] } | null)?.providers;
  if (!Array.isArray(rows)) return [];
  const out: Offer[] = [];
  for (const raw of rows) {
    const p = raw as Record<string, any>;
    if (typeof p?.id !== "string" || typeof p.url !== "string" || p.reserved || p.status === "paused") continue;
    let base: URL;
    try {
      base = new URL(p.url);
    } catch {
      continue;
    }
    if (base.protocol !== "https:" && base.hostname !== "127.0.0.1" && base.hostname !== "localhost") continue;
    const tariffs: any[] = Array.isArray(p.buyerTariffs) ? p.buyerTariffs : Array.isArray(p.tariffs) ? p.tariffs : [];
    const chat = tariffs.find((t) => String(t?.capability ?? "").includes("chat"));
    const price = Number(chat?.price ?? 0);
    for (const m of Array.isArray(p.models) ? p.models : []) {
      if (typeof m?.id !== "string") continue;
      // On LM Studio the provider serves only models its owner loaded; asking for another one is refused.
      if (m.engine === "lmstudio" && !m.loaded) continue;
      out.push({
        provider: p.id,
        providerName: String(p.name ?? p.id).slice(0, 80),
        baseUrl: new URL("v1", base.href.endsWith("/") ? base.href : base.href + "/").href,
        model: m.id,
        kind: m.kind === "embed" ? "embed" : "chat",
        loaded: Boolean(m.loaded),
        prefillTokPerSec: typeof m.prefillTokPerSec === "number" && m.prefillTokPerSec > 0 ? m.prefillTokPerSec : null,
        genTokPerSec: typeof m.genTokPerSec === "number" && m.genTokPerSec > 0 ? m.genTokPerSec : null,
        tools: typeof m.tools === "boolean" ? m.tools : null,
        contextLength: Number.isSafeInteger(m.contextLength) && m.contextLength > 0 ? m.contextLength : null,
        reasoning: Boolean(m.reasoning),
        tokPerSec: typeof p.measuredTokPerSec === "number" && p.measuredTokPerSec > 0 ? p.measuredTokPerSec : null,
        // A listed price is what will apply; while the market takes no payments (GET /v1/terms), nothing is charged.
        pricePerMOut: paymentsOff ? 0 : Number.isFinite(price) && price >= 0 ? price : 0,
        own: own.has(p.id),
        waitLight: Number(p.load?.freeInSec) > 0 ? Number(p.load.freeInSec) : 0,
        waitHeavy: Number(p.load?.heavyFreeInSec) > 0 ? Number(p.load.heavyFreeInSec) : 0,
      });
    }
  }
  return out;
}

/** A rough token count: about four characters per token, the system prompt and tool definitions included. */
export function estimateTokens(req: LLMRequest): number {
  let chars = (req.system ?? "").length;
  for (const m of req.messages) chars += (m.content ?? "").length + 16;
  if (req.tools?.length) chars += JSON.stringify(req.tools).length;
  return Math.ceil(chars / 4);
}

/**
 * A provider that is the market. Each call: read the offers, refuse the ones that may not take this step, rank the
 * rest (measured quality first), call the best and fall back to the next; every attempt goes into the ledger.
 */
export class MarketProvider implements Provider {
  readonly kind: ProviderKind = "market";
  private offers: { at: number; list: Offer[] } | null = null;
  private readonly own: Set<string>;

  constructor(private readonly opts: {
    id: string;
    baseUrl: string;
    ledger: OutcomeLedger;
    log: Logger;
    usageSink?: ModelUsageSink;
    timeoutMs?: number;
    market?: MarketConfig;
    rng?: () => number;
    fetchOffers?: () => Promise<Offer[]>;
  }) {
    this.own = new Set(opts.market?.ownProviders ?? []);
  }

  get id(): string {
    return this.opts.id;
  }

  private async currentOffers(fresh = false): Promise<Offer[]> {
    if (this.opts.fetchOffers) return this.opts.fetchOffers();
    if (this.opts.market?.managedTrust) return this.trustedOffers();
    if (!fresh && this.offers && Date.now() - this.offers.at < OFFERS_TTL_MS) return this.offers.list;
    const url = new URL("v1/providers", this.opts.baseUrl.endsWith("/") ? this.opts.baseUrl : this.opts.baseUrl + "/");
    const res = await fetchNoRedirect(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`market: the provider list answered HTTP ${res.status}`);
    // Unknown terms count as paid: an offer is free only when the market itself says it takes no payments.
    let paymentsOff = false;
    try {
      const terms = await fetchNoRedirect(new URL("terms", url), { signal: AbortSignal.timeout(8_000) });
      paymentsOff = terms.ok && ((await terms.json()) as { payments?: unknown } | null)?.payments === "off";
    } catch {
      paymentsOff = false;
    }
    const list = offersFromProviders(await res.json(), this.own, paymentsOff);
    this.offers = { at: Date.now(), list };
    return list;
  }

  private async trustedOffers(): Promise<Offer[]> {
    const token = process.env.ARGUS_DYNAMIS_TRUST_READER_TOKEN?.trim();
    const base = new URL(this.opts.baseUrl.replace(/\/+$/, "") + "/");
    if (!token || base.protocol !== "https:" || base.username || base.password) {
      throw new Error("market: trusted-provider mode requires an HTTPS relay and its trust reader token");
    }
    const [listed, registry] = await Promise.all([
      fetchNoRedirect(new URL("v1/providers", base), { signal: AbortSignal.timeout(8_000) }),
      fetchNoRedirect(new URL("v1/operator/trusted", base), {
        headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8_000),
      }),
    ]);
    if (!listed.ok || !registry.ok) throw new Error("market: trusted provider catalogue is unavailable");
    const row = await registry.json() as { providers?: unknown[]; mode?: string; priorities?: Record<string, unknown> };
    if (!Array.isArray(row.providers)) throw new Error("market: invalid trusted provider registry");
    const trusted = new Set(row.providers.filter((id): id is string => typeof id === "string" && /^p[0-9a-f]{20}$/.test(id)));
    return offersFromProviders(await listed.json(), trusted, true).filter(offer =>
      offer.own && offer.baseUrl === new URL(`p/${offer.provider}/v1`, base).href).map(offer => {
      const priority = row.mode === "manual" ? row.priorities?.[offer.provider] : undefined;
      return typeof priority === "number" && Number.isSafeInteger(priority) && priority >= 1 && priority <= 999
        ? { ...offer, priority } : offer;
    });
  }

  async chat(req: LLMRequest): Promise<LLMResponse> {
    const market = this.opts.market ?? {};
    const timeoutMs = this.opts.timeoutMs ?? (market.managedTrust ? TRUSTED_TIMEOUT_MS : 120_000);
    const step: Step = {
      taskClass: req.taskClass ?? (req.tools?.length ? "tool-use" : "general"),
      needsTools: Boolean(req.tools?.length),
      promptTokens: estimateTokens(req),
      maxOutputTokens: req.maxTokens ?? 1024,
      sensitivity: req.sensitivity ?? market.sensitivity ?? "public",
      deadlineMs: timeoutMs,
      budgetUsd: market.maxUsdPerCall ?? 0.05,
    };
    const budget = Math.max(1, market.attempts ?? 4);
    const tried = new Set<string>();
    const transient = new Map<string, number>();
    const key = (o: Offer) => `${o.provider}|${o.model}`;
    // At most one first try of an unmeasured offer per step (market-selector.ts rankOffers): a failed one costs a deadline.
    let trialUsed = false;
    const rank = async (fresh: boolean, retry = false) => {
      req.signal?.throwIfAborted();
      let offers = (await this.currentOffers(fresh)).filter((o) => retry ? transient.has(key(o)) : !tried.has(key(o)));
      req.signal?.throwIfAborted();
      if (req.model && req.model !== "auto") offers = offers.filter((o) => o.model === req.model);
      const ranking = rankOffers(offers, step, this.opts.ledger, {
        explore: fresh || market.managedTrust ? 0 : market.explore, rng: this.opts.rng,
      });
      if (market.managedTrust && ranking.ranked.length > 1) {
        // Keep the normal quality/reliability score, but make the current queue and service time
        // consequential even when both candidates are well inside the request's deadline.
        const currentScore = (candidate: typeof ranking.ranked[number]) =>
          candidate.score / Math.pow(candidate.expectedSeconds + 2, 0.35);
        ranking.ranked.sort((a, b) =>
          (a.offer.priority ?? 1000) - (b.offer.priority ?? 1000) || currentScore(b) - currentScore(a));
      }
      if (trialUsed) ranking.ranked = ranking.ranked.filter((c) => !c.trial);
      return ranking;
    };
    let { ranked, refused } = await rank(false);
    if (!ranked.length) {
      const why = refused.slice(0, 4).map((r) => `${r.offer.model}@${r.offer.providerName}: ${r.reason}`).join("; ");
      throw new Error(`market: no offer can take this ${step.taskClass} step${why ? ` (${why})` : " (no offers online)"}`);
    }
    let lastErr: Error = new Error("market: no attempt was made");
    let refetched = false;
    let retried = false;
    const minTimeoutMs = market.managedTrust ? TRUSTED_MIN_TIMEOUT_MS : 30_000;
    for (let attempts = 0; attempts < budget; attempts++) {
      req.signal?.throwIfAborted();
      if (!ranked.length) {
        // The list ran out: the market may have changed since it was read (a provider came online). Read it again once.
        if (!refetched) {
          refetched = true;
          ({ ranked } = await rank(true));
          if (ranked.length) this.opts.log.info(`market: read the market again, ${ranked.length} untried offer(s)`);
        }
        if (!ranked.length && transient.size && !retried) {
          await delay(Math.max(...transient.values()), undefined, { signal: req.signal });
          ({ ranked } = await rank(true, true));
          ranked = ranked.slice(0, 1);
          retried = true;
          if (ranked.length) this.opts.log.info("market: retrying a trusted GPU after a temporary failure");
        }
        if (!ranked.length) break;
      }
      const choice = ranked.shift()!;
      const o = choice.offer;
      tried.add(key(o));
      if (choice.trial) trialUsed = true;
      const provider = new OpenAICompatProvider({
        id: `market:${o.provider}`, kind: "openai", baseUrl: o.baseUrl, usageSink: this.opts.usageSink,
        apiKey: market.managedTrust && o.own ? process.env.ARGUS_DYNAMIS_TRUSTED_INFERENCE_TOKEN?.trim() : undefined,
        timeoutMs: Math.min(timeoutMs, Math.max(minTimeoutMs, Math.ceil(choice.expectedSeconds * 3_000))),
      });
      const started = Date.now();
      const base = { provider: o.provider, model: o.model, taskClass: step.taskClass, promptTokens: step.promptTokens };
      try {
        const res = await provider.chat({ ...req, model: o.model });
        const judged = structuralOutcome(res, step.needsTools);
        this.opts.ledger.add({
          at: new Date().toISOString(), ...base, promptTokens: res.usage.inputTokens || step.promptTokens,
          outputTokens: res.usage.outputTokens, seconds: (Date.now() - started) / 1000, ok: judged.ok, reason: judged.reason,
        });
        this.opts.log.info(`market: ${o.model} on ${o.providerName}${choice.explored ? " (exploring)" : ""}${choice.trial ? " (first try: its speed was only guessed)" : ""}, score ${choice.score.toFixed(2)}, ${judged.ok ? "ok" : judged.reason}`);
        if (judged.ok) return res;
        lastErr = new Error(`market: ${o.model} on ${o.providerName}: ${judged.reason}`);
      } catch (err) {
        req.signal?.throwIfAborted();
        const wait = market.managedTrust ? retryDelay(err) : undefined;
        if (wait !== undefined) transient.set(key(o), wait);
        const reason = (err as Error).message.slice(0, 160);
        this.opts.ledger.add({
          at: new Date().toISOString(), ...base, outputTokens: 0, seconds: (Date.now() - started) / 1000, ok: false, reason,
        });
        this.opts.log.warn(`market: ${o.model} on ${o.providerName} failed: ${reason}`);
        lastErr = err as Error;
      }
    }
    throw lastErr;
  }
}
