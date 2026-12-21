import type { LLMRequest, LLMResponse, Provider, Tier } from "../types.js";
import { type ArgusConfig, type ModelConfig, parseModelRef, providerKey } from "../config.js";
import type { Logger } from "../types.js";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAICompatProvider } from "./openai.js";
import { MarketProvider } from "./market.js";
import { OutcomeLedger } from "./model-outcomes.js";
import { chatWithLocalFallback } from "./local-fallback.js";
import { chatWithModelFallback } from "./model-fallback.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Thrown when only the DYNAMIS market could answer and the owner has not allowed it yet. */
export class MarketConsentNeeded extends Error {
  readonly code = "market_consent_needed";
  constructor(readonly marketUrl: string) {
    super(`No model of your own is connected. ARGUS can work on models shared on the DYNAMIS market (${marketUrl}), `
      + "but only after you allow it. The provider sees what ARGUS sends to it.");
  }
}

export interface ChatOptions {
  /** Asks the owner, in their channel, whether ARGUS may use the market. Without it ARGUS does not ask, and stops. */
  approveMarket?: (marketUrl: string) => Promise<boolean>;
}
import { modelUsageSink } from "./model-usage.js";
import { expandHome } from "../memory/store.js";

/**
 * Routes a request to the right provider for a tier and resolves the concrete
 * model id. Tiering is the cheapest token-economy lever: triage/route on a cheap
 * (often local) model, escalate to the core model for real work, reserve the
 * heavy model for genuinely hard sub-tasks.
 */
/** The provider's configured timeout when it is a sane number of milliseconds; otherwise the default. */
export function providerTimeoutMs(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 1_000 && raw <= 900_000 ? raw : undefined;
}

/** The task class a tier stands for when the caller does not name one. */
export function tierTaskClass(tier: Tier, tools: boolean): string {
  if (tier === "triage") return "triage";
  if (tier === "heavy") return "long-reasoning";
  return tools ? "tool-use" : "general";
}

export class ProviderRouter {
  private readonly providers = new Map<string, Provider>();
  private ledger: OutcomeLedger | undefined;
  /** The DYNAMIS market, used when no configured model answers and the owner allowed it (see constructor). */
  private fallback: MarketProvider | undefined;
  private fallbackUrl = "";
  private readonly consentPath: string;

  constructor(private readonly cfg: ArgusConfig, private readonly log: Logger) {
    const usageSink = modelUsageSink(expandHome(cfg.stateDir), cfg.mode, log);
    this.consentPath = join(expandHome(cfg.stateDir), "market-consent.json");
    for (const p of cfg.providers) {
      try {
        if (p.kind === "anthropic") {
          const key = providerKey(p);
          if (!key) {
            log.debug(`provider ${p.id} skipped (no ${p.apiKeyEnv})`);
            continue;
          }
          this.providers.set(p.id, new AnthropicProvider({ id: p.id, apiKey: key, usageSink }));
        } else if (p.kind === "market") {
          // The market: models on provider computers (DYNAMIS), chosen per step. baseUrl = the DYNAMIS server.
          if (!p.baseUrl) {
            log.warn(`provider ${p.id} skipped (no baseUrl: the market's address, e.g. https://dynamis.modelmarket.dev)`);
            continue;
          }
          this.ledger ??= new OutcomeLedger(expandHome(cfg.stateDir));
          this.providers.set(p.id, new MarketProvider({
            id: p.id, baseUrl: p.baseUrl, ledger: this.ledger, log, usageSink,
            timeoutMs: providerTimeoutMs(p.timeoutMs), market: cfg.market,
          }));
        } else {
          // openai-compatible + local
          if (!p.baseUrl) {
            log.warn(`provider ${p.id} skipped (no baseUrl)`);
            continue;
          }
          const key = providerKey(p);
          // Remote openai providers need a key; local (Ollama/vLLM) does not.
          if (p.kind !== "local" && p.apiKeyEnv && !key) {
            log.debug(`provider ${p.id} skipped (no ${p.apiKeyEnv})`);
            continue;
          }
          if (p.timeoutMs !== undefined && providerTimeoutMs(p.timeoutMs) === undefined) {
            log.warn(`provider ${p.id}: timeoutMs must be 1000-900000; using the default`);
          }
          this.providers.set(p.id, new OpenAICompatProvider({
            id: p.id, kind: p.kind, baseUrl: p.baseUrl, apiKey: key, usageSink, timeoutMs: providerTimeoutMs(p.timeoutMs),
          }));
        }
      } catch (err) {
        log.warn(`provider ${p.id} failed to init: ${(err as Error).message}`);
      }
    }
    log.debug(`providers ready: ${[...this.providers.keys()].join(", ") || "(none)"}`);
    // No model of your own connected: ARGUS can still work on the DYNAMIS market. Paid offers only when the economy
    // is on (a wallet or a mandate pays); otherwise only free offers qualify (the pilot is free).
    if (cfg.market?.fallback !== false) {
      const paid = cfg.economy?.enabled === true;
      this.ledger ??= new OutcomeLedger(expandHome(cfg.stateDir));
      this.fallbackUrl = cfg.market?.url ?? process.env.ARGUS_MARKET_URL ?? "https://dynamis.modelmarket.dev";
      this.fallback = new MarketProvider({
        id: "dynamis", baseUrl: this.fallbackUrl,
        ledger: this.ledger, log, usageSink, timeoutMs: 300_000,
        market: { ...cfg.market, maxUsdPerCall: paid ? cfg.market?.maxUsdPerCall ?? 0.05 : 0 },
      });
    }
  }

  /** True if at least one provider initialised. */
  get available(): boolean {
    return this.providers.size > 0;
  }

  list(): string[] {
    return [...this.providers.keys()];
  }

  /**
   * Resolve a tier to an available provider, keeping provider+model paired.
   * Falls back across tiers (e.g. core→triage→heavy) so a missing key for one
   * tier degrades to another usable model rather than failing — but never pairs
   * a provider with a model id from a different provider.
   */
  resolveTier(tier: Tier): { model: ModelConfig; provider: Provider; modelId: string } {
    const order: Tier[] =
      tier === "heavy" ? ["heavy", "core", "triage"] : tier === "triage" ? ["triage", "core", "heavy"] : ["core", "triage", "heavy"];
    for (const t of order) {
      const mc = this.cfg.models[t];
      if (!mc) continue;
      const { provider, model } = parseModelRef(mc.ref);
      const prov = this.providers.get(provider);
      if (prov) return { model: mc, provider: prov, modelId: model };
    }
    if (this.fallback) {
      if (!this.marketAllowed()) throw new MarketConsentNeeded(this.fallbackUrl);
      const maxTokens = this.cfg.models[tier]?.maxTokens ?? this.cfg.models.core.maxTokens;
      return { model: { ref: "dynamis/auto", pricing: { inputPerM: 0, outputPerM: 0 }, maxTokens }, provider: this.fallback, modelId: "auto" };
    }
    throw new Error("No usable LLM provider for any tier. Set an API key or run a local model (Ollama). See `argus doctor`.");
  }

  private async askMarket(opts: ChatOptions): Promise<boolean> {
    if (!opts.approveMarket) return false;
    const yes = await opts.approveMarket(this.fallbackUrl);
    this.recordMarketConsent(yes);
    return yes;
  }

  /** Whether the owner allowed the market fallback (an explicit yes, kept in <stateDir>/market-consent.json). */
  marketAllowed(): boolean {
    try {
      if (!existsSync(this.consentPath)) return false;
      const c = JSON.parse(readFileSync(this.consentPath, "utf8"));
      return c?.allowed === true && c?.url === this.fallbackUrl;
    } catch {
      return false;
    }
  }

  /** Record the owner's answer. A yes is kept until the file is removed or `market.fallback` is set to false. */
  recordMarketConsent(allowed: boolean): void {
    if (!allowed) return;
    mkdirSync(join(this.consentPath, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(this.consentPath, JSON.stringify({ allowed: true, url: this.fallbackUrl, at: new Date().toISOString() }) + "\n", { mode: 0o600 });
  }

  /** True when an error means the engine was not there at all (nothing listening), not that it answered badly. */
  static unreachable(err: unknown): boolean {
    const text = `${(err as Error)?.message ?? ""} ${String((err as { cause?: { code?: string } })?.cause?.code ?? "")}`;
    return /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|fetch failed/i.test(text);
  }

  async chat(tier: Tier, req: Omit<LLMRequest, "model">, opts: ChatOptions = {}): Promise<LLMResponse> {
    let resolved: ReturnType<ProviderRouter["resolveTier"]>;
    try {
      resolved = this.resolveTier(tier);
    } catch (err) {
      if (req.sensitivity === "secret" || !(err instanceof MarketConsentNeeded) || !(await this.askMarket(opts))) throw err;
      resolved = this.resolveTier(tier);
    }
    const { provider, modelId, model } = resolved;
    if (req.sensitivity === "secret" && provider.kind !== "local") {
      throw new Error("Secret context requires a configured local model");
    }
    const taskClass = req.taskClass ?? tierTaskClass(tier, Boolean(req.tools?.length));
    const call = { ...req, model: modelId, maxTokens: req.maxTokens ?? model.maxTokens, taskClass };
    // model.fallback (another provider's model) takes the step when this one cannot; see model-fallback.ts.
    return chatWithModelFallback(provider, call, model.fallback, this.providers, this.log, async () => {
      try {
        return await chatWithLocalFallback(provider, call, model.localFallback, this.providers, this.log);
      } catch (err) {
        // The default config names a local engine (Ollama) that may not be running. Nothing listening = no model
        // connected: go to the market instead of failing the task.
        if (req.sensitivity !== "secret" && this.fallback && provider !== this.fallback && provider.kind === "local" && ProviderRouter.unreachable(err)) {
          if (!this.marketAllowed() && !(await this.askMarket(opts))) throw new MarketConsentNeeded(this.fallbackUrl);
          this.log.info(`${provider.id} is not running; using the DYNAMIS market for this step`);
          return this.fallback.chat({ ...call, model: "auto" });
        }
        throw err;
      }
    });
  }
}
