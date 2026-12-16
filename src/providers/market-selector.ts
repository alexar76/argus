import type { OutcomeLedger, Record_ } from "./model-outcomes.js";

/**
 * Choosing a model on the market for one step (docs/market-model-selection.md).
 * Hard filters first: an offer that fails one is refused, whatever its price. Then a score in which the measured
 * quality of the model on this kind of step weighs most. Pure functions: the caller supplies offers and the ledger.
 */

export type Sensitivity = "public" | "private" | "secret";

export interface Offer {
  /** The provider computer (DYNAMIS provider id) or seller. */
  provider: string;
  providerName: string;
  /** OpenAI-compatible base URL that reaches exactly this provider. */
  baseUrl: string;
  model: string;
  kind: "chat" | "embed";
  loaded: boolean;
  /** null = the provider did not say. */
  tools: boolean | null;
  contextLength: number | null;
  reasoning: boolean;
  tokPerSec: number | null;
  /** USD per million output tokens the buyer pays (fee included). */
  pricePerMOut: number;
  /** One of the owner's own GPUs (`market.ownProviders`). */
  own: boolean;
  /** Operator priority for managed trusted providers in manual mode. Lower wins. */
  priority?: number;
  /** The speeds the provider measured on this model itself (tokens per second), until ARGUS has its own. */
  prefillTokPerSec?: number | null;
  genTokPerSec?: number | null;
  /** Seconds until the provider can start a light / a heavy request (its own load report); 0 = free now. */
  waitLight?: number;
  waitHeavy?: number;
}

export interface Step {
  taskClass: string;
  needsTools: boolean;
  promptTokens: number;
  maxOutputTokens: number;
  sensitivity: Sensitivity;
  deadlineMs: number;
  budgetUsd: number;
}

export interface Weights {
  quality: number;
  speed: number;
  reliability: number;
  trust: number;
  cost: number;
}

export interface Scored {
  offer: Offer;
  score: number;
  parts: Weights;
  expectedSeconds: number;
  expectedUsd: number;
  explored: boolean;
  /** A first try of an offer whose speed is only guessed and whose guess misses the deadline (see rankOffers). */
  trial?: boolean;
}

/** Steps whose answer is a word or a line: a reasoning model may spend the whole budget thinking and return nothing. */
const SHORT = new Set(["triage", "classify"]);

export function weightsFor(taskClass: string): Weights {
  if (SHORT.has(taskClass)) return { quality: 0.3, speed: 0.3, reliability: 0.15, trust: 0.05, cost: 0.2 };
  if (taskClass === "long-reasoning") return { quality: 0.65, speed: 0.05, reliability: 0.15, trust: 0.1, cost: 0.05 };
  return { quality: 0.45, speed: 0.2, reliability: 0.15, trust: 0.1, cost: 0.1 };
}

/** Until ARGUS has its own record of a model, a prior from its size: bigger models start a little higher. */
export function billionsOf(model: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*b(?![a-z])/i.exec(model);
  return m ? Number(m[1]) : null;
}

export function sizePrior(model: string): number {
  const billions = billionsOf(model);
  if (billions === null) return 0.55;
  return Math.min(0.85, Math.max(0.4, 0.45 + 0.08 * Math.log2(Math.max(billions, 0.5))));
}

/** Default speeds when neither the ledger nor the provider says: measured on the pilot Mac M4, 7B, 4-bit. */
const DEFAULT_SEC_PER_K_PROMPT = 8;
const DEFAULT_SEC_PER_OUT_TOKEN = 0.05;
const LOAD_SECONDS = 20;

export function expectedSeconds(offer: Offer, step: Step, rec: Record_): number {
  // Unmeasured: scale the 7B defaults by size. Time per token grows roughly with the number of weights read.
  const scale = Math.max(0.25, (billionsOf(offer.model) ?? 7) / 7);
  // Order of trust: ARGUS's own measurements, then what the provider measured on this model, then a guess by size.
  const secPerKPrompt = rec.secPerKPrompt ?? (offer.prefillTokPerSec ? 1000 / offer.prefillTokPerSec : DEFAULT_SEC_PER_K_PROMPT * scale);
  const prompt = secPerKPrompt * (step.promptTokens / 1000);
  const perOut = rec.secPerOutToken ?? (offer.genTokPerSec ? 1 / offer.genTokPerSec
    : offer.tokPerSec ? 1 / offer.tokPerSec : DEFAULT_SEC_PER_OUT_TOKEN * scale);
  // Expect about a third of the output allowance to be used.
  const service = prompt + perOut * Math.ceil(step.maxOutputTokens / 3) + (offer.loaded ? 0 : LOAD_SECONDS);
  // A busy provider starts later: a heavy request (over 20 s) waits for a heavy slot, one slot stays for light ones.
  const wait = service > HEAVY_SECONDS ? offer.waitHeavy ?? 0 : offer.waitLight ?? 0;
  return service + Math.max(0, wait);
}

const HEAVY_SECONDS = 20;

export function expectedUsd(offer: Offer, step: Step): number {
  return (offer.pricePerMOut * Math.ceil(step.maxOutputTokens / 3)) / 1_000_000;
}

const COOL_DOWN_MS = 30 * 60_000;

/** After a failed first try, an unmeasured offer is not tried again for this long. */
const TRIAL_COOL_DOWN_MS = 6 * 60 * 60_000;

/**
 * The prompt time of this offer is a guess from the model's size: neither ARGUS (calls of 1000+ prompt tokens that
 * finished) nor the provider measured it. The guess is calibrated on one 7B Mac and can miss by an order of magnitude:
 * on 2026-12-15 it said 250 s for a 17k-token step that the RTX 4060 laptop answered in 15 s.
 */
export function speedUnmeasured(offer: Offer, rec: Record_): boolean {
  return rec.secPerKPrompt === null && !offer.prefillTokPerSec;
}

/** Why an offer may not take this step, or null when it may. */
export function refusal(offer: Offer, step: Step, provRec: Record_, lastFailureAt: number, now: number): string | null {
  if (offer.kind !== "chat") return "not a chat model";
  if (step.needsTools && offer.tools === false) return "no function calling";
  if (offer.contextLength !== null && offer.contextLength < step.promptTokens + step.maxOutputTokens) {
    return `context ${offer.contextLength} < ${step.promptTokens + step.maxOutputTokens} tokens`;
  }
  if (offer.reasoning && SHORT.has(step.taskClass)) return "reasoning model for a short answer";
  if (step.sensitivity === "secret") return "secret data stays on this machine";
  if (step.sensitivity === "private" && !offer.own) return "private data goes only to your own GPUs";
  if (expectedUsd(offer, step) > step.budgetUsd) return "over budget";
  if (provRec.lastFailures >= 3 && now - lastFailureAt < COOL_DOWN_MS) return "cooling down after 3 failures";
  return null;
}

export interface RankOptions {
  explore?: number;
  rng?: () => number;
  now?: number;
}

export interface Ranking {
  ranked: Scored[];
  refused: { offer: Offer; reason: string }[];
}

export function rankOffers(offers: Offer[], step: Step, ledger: OutcomeLedger, opts: RankOptions = {}): Ranking {
  const now = opts.now ?? Date.now();
  const w = weightsFor(step.taskClass);
  const refused: Ranking["refused"] = [];
  const scored: Scored[] = [];
  // Offers refused only on a guessed speed. Refusing them for good meant ARGUS never measured them: on 2026-12-15 both
  // of the owner's GPUs were refused on a 250-290 s guess for every tool step, which one of them answers in 15 s.
  const trials: { offer: Offer; secs: number; reason: string }[] = [];
  for (const offer of offers) {
    const provRec = ledger.forProvider(offer.provider, offer.model);
    const lastFailureAt = ledger.lastFailureAt(offer.provider);
    const why = refusal(offer, step, provRec, lastFailureAt, now);
    if (why) {
      refused.push({ offer, reason: why });
      continue;
    }
    const secs = expectedSeconds(offer, step, provRec);
    if (secs * 1000 > step.deadlineMs) {
      const reason = `expected ${Math.round(secs)} s > deadline ${Math.round(step.deadlineMs / 1000)} s`;
      const triedLately = provRec.lastFailures > 0 && now - lastFailureAt < TRIAL_COOL_DOWN_MS;
      if (speedUnmeasured(offer, provRec) && !triedLately) trials.push({ offer, secs, reason });
      else refused.push({ offer, reason });
      continue;
    }
    const modelRec = ledger.forModel(offer.model, step.taskClass);
    const prior = sizePrior(offer.model);
    const anyProv = ledger.forProvider(offer.provider);
    const parts: Weights = {
      // The prior counts as four attempts: one lucky success must not outweigh a much faster provider.
      quality: (modelRec.successes + 4 * prior) / (modelRec.attempts + 4),
      speed: Math.max(0, Math.min(1, 1 - (secs * 1000) / step.deadlineMs)),
      reliability: (anyProv.successes + 1) / (anyProv.attempts + 2),
      trust: Math.min(1, 0.5 + anyProv.successes / 40),
      cost: 0, // filled below, relative to the cheapest
    };
    scored.push({ offer, score: 0, parts, expectedSeconds: secs, expectedUsd: expectedUsd(offer, step), explored: false });
  }
  const cheapest = Math.min(...scored.map((s) => s.expectedUsd), Infinity);
  for (const s of scored) {
    s.parts.cost = s.expectedUsd <= 0 ? 1 : cheapest / s.expectedUsd;
    s.score = w.quality * s.parts.quality + w.speed * s.parts.speed + w.reliability * s.parts.reliability
      + w.trust * s.parts.trust + w.cost * s.parts.cost;
  }
  scored.sort((a, b) => b.score - a.score);

  // Exploration: now and then a public step goes to a qualifying model ARGUS has hardly tried, so a new provider can
  // show what it does. Never for private data.
  const explore = opts.explore ?? 0.05;
  if (step.sensitivity === "public" && scored.length > 1 && (opts.rng ?? Math.random)() < explore) {
    const i = scored.findIndex((s) => ledger.forModel(s.offer.model, step.taskClass).attempts < 10);
    if (i > 0) {
      const pick = scored.splice(i, 1)[0];
      if (pick) {
        pick.explored = true;
        scored.unshift(pick);
      }
    }
  }

  // When nothing qualifies, one offer refused only on a guessed speed gets a first try with the whole deadline: the
  // fastest guess first. Its outcome goes into the ledger, so the next step is chosen on a measurement. One trial per
  // step keeps the worst case to one deadline before the caller's fallback; a failed trial waits TRIAL_COOL_DOWN_MS.
  trials.sort((a, b) => a.secs - b.secs);
  const first = scored.length ? undefined : trials.shift();
  if (first) {
    scored.push({
      offer: first.offer, score: 0, parts: { quality: 0, speed: 0, reliability: 0, trust: 0, cost: 0 },
      expectedSeconds: step.deadlineMs / 1000, expectedUsd: expectedUsd(first.offer, step), explored: false, trial: true,
    });
  }
  for (const t of trials) refused.push({ offer: t.offer, reason: `${t.reason} (speed guessed; tried only when nothing else fits)` });
  return { ranked: scored, refused };
}
