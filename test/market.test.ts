import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OutcomeLedger, modelFamily, structuralOutcome } from "../src/providers/model-outcomes.js";
import { type Offer, type Step, expectedSeconds, rankOffers, refusal, sizePrior } from "../src/providers/market-selector.js";
import { MarketProvider, estimateTokens, offersFromProviders } from "../src/providers/market.js";
import { MarketConsentNeeded, ProviderRouter, tierTaskClass } from "../src/providers/router.js";
import { requiresExactApproval } from "../src/core/approval-preview.js";

const log = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
const dir = () => mkdtempSync(join(tmpdir(), "argus-market-"));

function offer(over: Partial<Offer> = {}): Offer {
  return {
    provider: "p1", providerName: "Mac", baseUrl: "https://dynamis.example/p/p1/v1", model: "qwen2.5-7b-instruct",
    kind: "chat", loaded: true, tools: true, contextLength: 32768, reasoning: false, tokPerSec: 40, pricePerMOut: 0,
    own: false, ...over,
  };
}

function step(over: Partial<Step> = {}): Step {
  return {
    taskClass: "general", needsTools: false, promptTokens: 2000, maxOutputTokens: 600, sensitivity: "public",
    deadlineMs: 300_000, budgetUsd: 0.05, ...over,
  };
}

const empty = { attempts: 0, successes: 0, secPerKPrompt: null, secPerOutToken: null, lastFailures: 0 };

function answer(content: string) {
  return new Response(JSON.stringify({ model: "m", choices: [{ message: { content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 5 } }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("hard filters", () => {
  it("refuse what a lower price cannot buy back", () => {
    const now = Date.now();
    expect(refusal(offer({ tools: false }), step({ needsTools: true }), empty, 0, now)).toBe("no function calling");
    expect(refusal(offer({ contextLength: 2048 }), step(), empty, 0, now)).toMatch(/^context 2048/);
    expect(refusal(offer({ reasoning: true }), step({ taskClass: "triage" }), empty, 0, now)).toBe("reasoning model for a short answer");
    expect(refusal(offer(), step({ sensitivity: "private" }), empty, 0, now)).toBe("private data goes only to your own GPUs");
    expect(refusal(offer({ own: true }), step({ sensitivity: "private" }), empty, 0, now)).toBeNull();
    expect(refusal(offer({ own: true }), step({ sensitivity: "secret" }), empty, 0, now)).toBe("secret data stays on this machine");
    expect(refusal(offer({ pricePerMOut: 1000 }), step({ budgetUsd: 0 }), empty, 0, now)).toBe("over budget");
    expect(refusal(offer(), step(), { ...empty, lastFailures: 3 }, now - 60_000, now)).toBe("cooling down after 3 failures");
    expect(refusal(offer(), step(), { ...empty, lastFailures: 3 }, now - 31 * 60_000, now)).toBeNull();
  });

  it("refuse an offer that cannot finish before the deadline", () => {
    const measured = offer({ loaded: false, contextLength: 131072, prefillTokPerSec: 200 });
    const r = rankOffers([measured], step({ promptTokens: 40_000, deadlineMs: 60_000 }), new OutcomeLedger(dir()));
    expect(r.ranked).toHaveLength(0);
    expect(r.refused[0].reason).toMatch(/^expected \d+ s > deadline 60 s$/);
  });
});

describe("first try of an offer whose speed is only guessed", () => {
  // 2026-12-15: a 17k-token step was guessed at 250 s on the RTX 4060 laptop, which answered it in 15 s.
  const big = step({ promptTokens: 40_000, deadlineMs: 60_000, needsTools: true, taskClass: "tool-use" });
  const unmeasured = (over: Partial<Offer> = {}) => offer({ contextLength: 131072, ...over });

  it("tries it with the whole deadline when nothing else qualifies", () => {
    const r = rankOffers([unmeasured()], big, new OutcomeLedger(dir()));
    expect(r.ranked).toHaveLength(1);
    expect(r.ranked[0]).toMatchObject({ trial: true, expectedSeconds: 60 });
    expect(r.refused).toHaveLength(0);
  });

  it("leaves it out while a measured or fitting offer exists", () => {
    const fits = offer({ provider: "p2", contextLength: 131072, prefillTokPerSec: 5_000 });
    const r = rankOffers([unmeasured(), fits], big, new OutcomeLedger(dir()));
    expect(r.ranked.map((s) => [s.offer.provider, Boolean(s.trial)])).toEqual([["p2", false]]);
    expect(r.refused[0].reason).toMatch(/^expected \d+ s > deadline 60 s \(speed guessed; tried only when nothing else fits\)$/);
  });

  it("tries one per step, the fastest guess first", () => {
    const r = rankOffers([unmeasured({ provider: "p27", model: "qwen3.8-27b" }), unmeasured({ provider: "p9", model: "qwen3.5-9b" })],
      big, new OutcomeLedger(dir()));
    expect(r.ranked.map((s) => s.offer.provider)).toEqual(["p9"]);
    expect(r.refused.map((x) => x.offer.provider)).toEqual(["p27"]);
  });

  it("does not try again for six hours after a failed try, and judges by measurement after a finished one", () => {
    const now = Date.parse("2026-12-16T12:00:00Z");
    const failed = new OutcomeLedger(dir());
    failed.add({ at: "2026-12-16T11:00:00Z", provider: "p1", model: "qwen2.5-7b-instruct", taskClass: "tool-use",
      promptTokens: 40_000, outputTokens: 0, seconds: 60, ok: false, reason: "timeout" });
    expect(rankOffers([unmeasured()], big, failed, { now }).ranked).toHaveLength(0);
    expect(rankOffers([unmeasured()], big, failed, { now: now + 6 * 3_600_000 }).ranked[0]?.trial).toBe(true);
    const finished = new OutcomeLedger(dir());
    finished.add({ at: "2026-12-16T11:00:00Z", provider: "p1", model: "qwen2.5-7b-instruct", taskClass: "tool-use",
      promptTokens: 17_065, outputTokens: 4, seconds: 15, ok: true, reason: "structural" });
    const r = rankOffers([unmeasured()], big, finished, { now });
    expect(r.ranked[0]!.trial).toBeUndefined();
    expect(r.ranked[0]!.expectedSeconds).toBeLessThan(60);
  });

  it("makes one try per step even when the first try fails and the market is read again", async () => {
    const fetchMock = vi.fn(async () => new Response("offline", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const ledger = new OutcomeLedger(dir());
    const second = unmeasured({ provider: "p2", baseUrl: "https://dynamis.example/p/p2/v1" });
    const market = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger, log, timeoutMs: 60_000,
      market: { managedTrust: true }, fetchOffers: async () => [unmeasured({ own: true }), { ...second, own: true }] });
    const task = { model: "auto", maxTokens: 30, messages: [{ role: "user" as const, content: "word ".repeat(32_000) }],
      tools: [{ name: "calc", description: "add", inputSchema: { type: "object", properties: {} } }] };
    await expect(market.chat(task as any)).rejects.toThrow("HTTP 503");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The next step skips the computer that just failed its try and tries the other one.
    await expect(market.chat(task as any)).rejects.toThrow("HTTP 503");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://dynamis.example/p/p1/v1/chat/completions", "https://dynamis.example/p/p2/v1/chat/completions",
    ]);
  });
});

describe("the score", () => {
  it("lets measured quality on this kind of step beat a faster model that keeps failing", () => {
    const ledger = new OutcomeLedger(dir());
    const at = new Date().toISOString();
    for (let i = 0; i < 10; i++) {
      ledger.add({ at, provider: "slow", model: "good-7b", taskClass: "general", promptTokens: 1000, outputTokens: 50, seconds: 20, ok: true, reason: "structural" });
      ledger.add({ at, provider: "fast", model: "bad-7b", taskClass: "general", promptTokens: 1000, outputTokens: 50, seconds: 2, ok: i % 3 === 0, reason: "empty answer" });
    }
    const r = rankOffers([offer({ provider: "fast", model: "bad-7b" }), offer({ provider: "slow", model: "good-7b" })], step(), ledger, { explore: 0 });
    expect(r.ranked[0].offer.model).toBe("good-7b");
    expect(r.ranked[0].parts.quality).toBeGreaterThan(r.ranked[1].parts.quality);
  });

  it("expects a bigger unmeasured model to be slower, and believes measurements over that guess", () => {
    const big = expectedSeconds(offer({ model: "qwen3.8-27b-mlx" }), step({ promptTokens: 12_000 }), empty);
    const small = expectedSeconds(offer({ model: "qwen2.5-7b-instruct" }), step({ promptTokens: 12_000 }), empty);
    expect(big).toBeGreaterThan(300);
    expect(small).toBeLessThan(120);
    expect(expectedSeconds(offer({ model: "qwen3.8-27b-mlx" }), step({ promptTokens: 12_000 }), { ...empty, secPerKPrompt: 2 })).toBeLessThan(60);
  });

  it("measures prompt speed only on long prompts", () => {
    const ledger = new OutcomeLedger(dir());
    const at = new Date().toISOString();
    ledger.add({ at, provider: "p", model: "m", taskClass: "triage", promptTokens: 250, outputTokens: 2, seconds: 32, ok: true, reason: "structural" });
    expect(ledger.forProvider("p").secPerKPrompt).toBeNull();
    ledger.add({ at, provider: "p", model: "m", taskClass: "tool-use", promptTokens: 13_000, outputTokens: 60, seconds: 100, ok: true, reason: "structural" });
    expect(ledger.forProvider("p").secPerKPrompt).toBeLessThan(8);
  });

  it("counts the provider's wait: a free provider beats a busy one, and a heavy step waits for a heavy slot", () => {
    const ledger = new OutcomeLedger(dir());
    const busy = offer({ provider: "busy", waitLight: 0, waitHeavy: 200 });
    const free = offer({ provider: "free" });
    expect(expectedSeconds(busy, step({ promptTokens: 300, maxOutputTokens: 60 }), empty)).toBeLessThan(20);
    expect(expectedSeconds(busy, step({ promptTokens: 12_000 }), empty)).toBeGreaterThan(200);
    const r = rankOffers([busy, free], step({ promptTokens: 12_000 }), ledger, { explore: 0 });
    expect(r.ranked[0].offer.provider).toBe("free");
  });

  it("starts bigger models a little higher until ARGUS has its own record", () => {
    expect(sizePrior("qwen2.5-32b")).toBeGreaterThan(sizePrior("qwen2.5:7b"));
    expect(sizePrior("qwen2.5:7b")).toBeGreaterThan(sizePrior("qwen2.5:1.5b"));
    expect(sizePrior("mystery-model")).toBe(0.55);
  });

  it("explores a hardly tried model on a public step, never on a private one", () => {
    const ledger = new OutcomeLedger(dir());
    const at = new Date().toISOString();
    for (let i = 0; i < 12; i++) ledger.add({ at, provider: "p1", model: "known-7b", taskClass: "general", promptTokens: 500, outputTokens: 20, seconds: 5, ok: true, reason: "structural" });
    const offers = [offer({ model: "known-7b" }), offer({ provider: "p2", model: "new-3b", own: true }), offer({ provider: "p1b", model: "known-7b", own: true })];
    const pub = rankOffers(offers, step(), ledger, { explore: 1, rng: () => 0 });
    expect(pub.ranked[0].offer.model).toBe("new-3b");
    expect(pub.ranked[0].explored).toBe(true);
    const priv = rankOffers(offers, step({ sensitivity: "private" }), ledger, { explore: 1, rng: () => 0 });
    expect(priv.ranked.every((s) => !s.explored)).toBe(true);
  });
});

describe("outcomes", () => {
  it("judge an answer by what can be checked without reading it", () => {
    const base = { usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 }, model: "m" };
    expect(structuralOutcome({ ...base, content: "", toolCalls: [], stopReason: "stop" }, false).reason).toBe("empty answer");
    expect(structuralOutcome({ ...base, content: "x", toolCalls: [], stopReason: "length" }, false).ok).toBe(false);
    expect(structuralOutcome({ ...base, content: "", toolCalls: [{ id: "1", name: "f", arguments: {} }], stopReason: "tool_use" }, true).ok).toBe(true);
    expect(structuralOutcome({ ...base, content: "", toolCalls: [{ id: "1", name: "f", arguments: "x" as any }], stopReason: "tool_use" }, true).ok).toBe(false);
  });
});

describe("reading the market", () => {
  it("turns DYNAMIS providers into offers, skipping rented and paused ones and marking the owner's own", () => {
    const offers = offersFromProviders({ providers: [
      { id: "p1", name: "Mac", url: "https://dynamis.example/p/p1/", status: "serving", measuredTokPerSec: 30,
        buyerTariffs: [{ capability: "chat", price: 0.11 }],
        models: [{ id: "qwen", kind: "chat", loaded: true, tools: true, contextLength: 32768 }, { id: "nomic", kind: "embed" }] },
      { id: "p2", url: "https://dynamis.example/p/p2/", reserved: true, models: [{ id: "x" }] },
      { id: "p3", url: "https://dynamis.example/p/p3/", status: "paused", models: [{ id: "y" }] },
      { id: "p4", url: "http://evil.example/p/p4/", models: [{ id: "z" }] },
    ] }, new Set(["p1"]));
    expect(offers.map((o) => `${o.provider}/${o.model}/${o.kind}`)).toEqual(["p1/qwen/chat", "p1/nomic/embed"]);
    expect(offers[0]).toMatchObject({ baseUrl: "https://dynamis.example/p/p1/v1", tools: true, own: true, pricePerMOut: 0.11, tokPerSec: 30 });
    const loaded = offersFromProviders({ providers: [{ id: "p9", url: "https://dynamis.example/p/p9/", load: { freeInSec: 0, heavyFreeInSec: 75 }, models: [{ id: "q" }] }] }, new Set());
    expect(loaded[0]).toMatchObject({ waitLight: 0, waitHeavy: 75 });
    const lm = offersFromProviders({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", models: [
      { id: "loaded-7b", engine: "lmstudio", loaded: true }, { id: "idle-27b", engine: "lmstudio", loaded: false }, { id: "ol", engine: "ollama" }] }] }, new Set());
    expect(lm.map((o) => o.model)).toEqual(["loaded-7b", "ol"]);
    const pilot = offersFromProviders({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", buyerTariffs: [{ capability: "chat", price: 0.11 }], models: [{ id: "q" }] }] }, new Set(), true);
    expect(pilot[0].pricePerMOut).toBe(0);
  });

  it("counts the system prompt and the tool definitions", () => {
    expect(estimateTokens({ model: "m", system: "x".repeat(400), messages: [{ role: "user", content: "y".repeat(400) }] })).toBeGreaterThan(200);
  });
});

describe("MarketProvider", () => {
  it("uses the current relay allowlist and never sends chat to an untrusted provider", async () => {
    const first = "paabbccddeeff00112233";
    const second = "p11223344556677889900";
    let trusted = [first];
    let mode = "automatic";
    let firstPaused = false;
    const chats: string[] = [];
    vi.stubEnv("ARGUS_DYNAMIS_TRUST_READER_TOKEN", "reader-key");
    vi.stubEnv("ARGUS_DYNAMIS_TRUSTED_INFERENCE_TOKEN", "inference-key");
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/operator/trusted")) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer reader-key");
        return Response.json({ providers: trusted, mode, priorities: { [first]: 1, [second]: 2 } });
      }
      if (url.endsWith("/v1/providers")) {
        expect(new Headers(init?.headers).get("authorization")).toBeNull();
        return Response.json({ providers: [first, second].map(id => ({
          id, url: `https://dynamis.example/p/${id}/`, models: [{ id: "qwen", kind: "chat", loaded: true }],
          status: id === first && firstPaused ? "paused" : "serving",
          load: { freeInSec: id === first ? 12 : 0 },
          buyerTariffs: [{ capability: "chat", price: 99 }],
        })) });
      }
      chats.push(url);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer inference-key");
      expect(init?.redirect).toBe("error");
      return answer("trusted GPU");
    }));
    const market = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger: new OutcomeLedger(dir()), log,
      market: { managedTrust: true, sensitivity: "private", maxUsdPerCall: 0 } });
    const task = { model: "auto", messages: [{ role: "user" as const, content: "Hi" }] };
    await market.chat(task);
    trusted = [first, second];
    await market.chat(task);
    mode = "manual";
    await market.chat(task);
    firstPaused = true;
    await market.chat(task);
    firstPaused = false;
    trusted = [second];
    await market.chat(task);
    trusted = [];
    await expect(market.chat(task)).rejects.toThrow("no offer");
    expect(chats).toEqual([
      `https://dynamis.example/p/${first}/v1/chat/completions`,
      `https://dynamis.example/p/${second}/v1/chat/completions`,
      `https://dynamis.example/p/${first}/v1/chat/completions`,
      `https://dynamis.example/p/${second}/v1/chat/completions`,
      `https://dynamis.example/p/${second}/v1/chat/completions`,
    ]);
  });

  it("falls back to the next offer when the chosen one does not answer, and records both attempts", async () => {
    const state = dir();
    const ledger = new OutcomeLedger(state);
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/p/dead/")) throw new TypeError("fetch failed");
      return answer("hello from the second");
    });
    vi.stubGlobal("fetch", fetchMock);
    const p = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger, log, rng: () => 1,
      fetchOffers: async () => [offer({ provider: "dead", baseUrl: "https://dynamis.example/p/dead/v1", model: "big-14b" }), offer({ provider: "alive" })] });
    const res = await p.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] });
    expect(res.content).toBe("hello from the second");
    const lines = readFileSync(join(state, "model-outcomes.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.map((l) => [l.provider, l.ok])).toEqual([["dead", false], ["alive", true]]);
    expect(lines.join("")).not.toContain("hi");
  });

  it("keeps the attempt timeout active after headers when the caller supplied a longer deadline, then retries once", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (fetchMock.mock.calls.length > 1) return answer("recovered");
      return new Response(new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
        },
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const ledger = new OutcomeLedger(dir());
    const market = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger, log,
      timeoutMs: 1_000, market: { managedTrust: true }, fetchOffers: async () => [offer({ own: true })] });
    const task = { model: "auto", maxTokens: 1, messages: [{ role: "user" as const, content: "hi" }], signal: AbortSignal.timeout(4_000) };
    expect((await market.chat(task)).content).toBe("recovered");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(ledger.forProvider("p1")).toMatchObject({ attempts: 2, successes: 1 });
  });

  it("tries an alternative before retrying and applies the attempt limit to retries", async () => {
    const fetchMock = vi.fn(async (url: string) => String(url).includes("/p/p1/")
      ? new Response("offline", { status: 503 }) : answer("fallback"));
    vi.stubGlobal("fetch", fetchMock);
    const options = { id: "market", baseUrl: "https://dynamis.example", ledger: new OutcomeLedger(dir()), log };
    const first = offer({ own: true, priority: 1 });
    const second = offer({ own: true, provider: "p2", baseUrl: "https://dynamis.example/p/p2/v1" });
    const task = { model: "auto", messages: [{ role: "user" as const, content: "hi" }] };
    const market = new MarketProvider({ ...options, market: { managedTrust: true }, fetchOffers: async () => [first, second] });
    expect((await market.chat(task)).content).toBe("fallback");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://dynamis.example/p/p1/v1/chat/completions", "https://dynamis.example/p/p2/v1/chat/completions",
    ]);
    fetchMock.mockClear();
    const single = new MarketProvider({ ...options, market: { managedTrust: true, attempts: 1 }, fetchOffers: async () => [first] });
    await expect(single.chat(task)).rejects.toThrow("HTTP 503");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    const persistent = new MarketProvider({ ...options, ledger: new OutcomeLedger(dir()), market: { managedTrust: true },
      fetchOffers: async () => [first] });
    await expect(persistent.chat(task)).rejects.toThrow("HTTP 503");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([[401, ""], [429, "60"]])("does not retry HTTP %i with Retry-After %s", async (status, wait) => {
    const fetchMock = vi.fn(async () => new Response("refused", { status, headers: wait ? { "Retry-After": wait } : {} }));
    vi.stubGlobal("fetch", fetchMock);
    const market = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger: new OutcomeLedger(dir()), log,
      market: { managedTrust: true }, fetchOffers: async () => [offer({ own: true })] });
    await expect(market.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(`HTTP ${status}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops the step immediately when the caller cancels an attempt", async () => {
    const cancel = new AbortController();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      cancel.abort();
      init?.signal?.throwIfAborted();
      return answer("unexpected");
    });
    vi.stubGlobal("fetch", fetchMock);
    const ledger = new OutcomeLedger(dir());
    const market = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger, log,
      market: { managedTrust: true }, fetchOffers: async () => [offer({ own: true })] });
    await expect(market.chat({ model: "auto", messages: [{ role: "user", content: "hi" }], signal: cancel.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ledger.forProvider("p1").attempts).toBe(0);
  });

  it("reads the market again when every ranked offer failed, and tries the new one", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/p/old/")) return new Response("down", { status: 502 });
      return answer("from the newcomer");
    }));
    const p = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger: new OutcomeLedger(dir()), log, rng: () => 1,
      fetchOffers: async () => (++reads === 1 ? [offer({ provider: "old", baseUrl: "https://dynamis.example/p/old/v1" })]
        : [offer({ provider: "old", baseUrl: "https://dynamis.example/p/old/v1" }), offer({ provider: "new", baseUrl: "https://dynamis.example/p/new/v1" })]) });
    const res = await p.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] });
    expect(res.content).toBe("from the newcomer");
    expect(reads).toBe(2);
  });

  it("says why when no offer can take the step", async () => {
    const p = new MarketProvider({ id: "market", baseUrl: "https://dynamis.example", ledger: new OutcomeLedger(dir()), log,
      fetchOffers: async () => [offer({ tools: false })] });
    await expect(p.chat({ model: "auto", messages: [{ role: "user", content: "x" }], tools: [{ name: "t", description: "d" } as any] }))
      .rejects.toThrow(/no function calling/);
  });
});

describe("router", () => {
  it("names a task class for each tier", () => {
    expect(tierTaskClass("triage", false)).toBe("triage");
    expect(tierTaskClass("core", true)).toBe("tool-use");
    expect(tierTaskClass("heavy", false)).toBe("long-reasoning");
  });

  function cfg(over: Record<string, unknown> = {}) {
    return {
      mode: "live", stateDir: dir(), providers: [], economy: { enabled: false },
      models: { core: { ref: "anthropic/claude", pricing: { inputPerM: 0, outputPerM: 0 }, maxTokens: 512 } }, ...over,
    } as any;
  }

  it("works on the DYNAMIS market when no model is connected, but only after the owner said yes", () => {
    const r = new ProviderRouter(cfg(), log);
    expect(() => r.resolveTier("core")).toThrow(MarketConsentNeeded);
    r.recordMarketConsent(true);
    const t = r.resolveTier("core");
    expect(t.provider.id).toBe("dynamis");
    expect(t.modelId).toBe("auto");
  });

  it("asks through the channel's approver, remembers a yes and sends nothing on a no", async () => {
    const fetchMock = vi.fn(async (url: string) => String(url).endsWith("/v1/providers")
      ? new Response(JSON.stringify({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", models: [{ id: "qwen-7b", kind: "chat", loaded: true }] }] }))
      : answer("served by the market"));
    vi.stubGlobal("fetch", fetchMock);
    const state = dir();
    const no = new ProviderRouter(cfg({ stateDir: state, market: { url: "https://dynamis.example", explore: 0 } }), log);
    const askNo = vi.fn(async () => false);
    await expect(no.chat("core", { messages: [{ role: "user", content: "hi" }] }, { approveMarket: askNo })).rejects.toThrow(MarketConsentNeeded);
    expect(askNo).toHaveBeenCalledWith("https://dynamis.example");
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(no.chat("core", { messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(MarketConsentNeeded);

    const askYes = vi.fn(async () => true);
    const yes = new ProviderRouter(cfg({ stateDir: state, market: { url: "https://dynamis.example", explore: 0 } }), log);
    expect((await yes.chat("core", { messages: [{ role: "user", content: "hi" }] }, { approveMarket: askYes })).content).toBe("served by the market");
    const again = new ProviderRouter(cfg({ stateDir: state, market: { url: "https://dynamis.example", explore: 0 } }), log);
    const askAgain = vi.fn(async () => false);
    expect((await again.chat("core", { messages: [{ role: "user", content: "hi" }] }, { approveMarket: askAgain })).content).toBe("served by the market");
    expect(askAgain).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(join(state, "market-consent.json"), "utf8"))).toMatchObject({ allowed: true, url: "https://dynamis.example" });
  });

  it("does not carry a yes over to a different market address", () => {
    const state = dir();
    new ProviderRouter(cfg({ stateDir: state, market: { url: "https://dynamis.example" } }), log).recordMarketConsent(true);
    const other = new ProviderRouter(cfg({ stateDir: state, market: { url: "https://other.example" } }), log);
    expect(() => other.resolveTier("core")).toThrow(MarketConsentNeeded);
  });

  it("goes to the market when the local engine is not running", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).startsWith("http://127.0.0.1:11434")) throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      if (String(url).endsWith("/v1/providers")) {
        return new Response(JSON.stringify({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", models: [{ id: "qwen-7b", kind: "chat", loaded: true }] }] }));
      }
      return answer("served by the market");
    }));
    const r = new ProviderRouter(cfg({
      providers: [{ id: "local", kind: "local", baseUrl: "http://127.0.0.1:11434/v1" }],
      models: { core: { ref: "local/llama3.1", pricing: { inputPerM: 0, outputPerM: 0 }, maxTokens: 512 } },
      market: { url: "https://dynamis.example", explore: 0 },
    }), log);
    const res = await r.chat("core", { messages: [{ role: "user", content: "hi" }] }, { approveMarket: async () => true });
    expect(res.content).toBe("served by the market");
  });

  it("tries only the configured local standby when the primary is unreachable", async () => {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (String(url).startsWith("https://mac.example/")) return new Response("offline", { status: 503 });
      expect(JSON.parse(String(init.body))).toMatchObject({ model: "qwen2.5:7b", max_tokens: 512 });
      return answer("served by Windows");
    });
    vi.stubGlobal("fetch", fetchMock);
    const router = new ProviderRouter(cfg({
      providers: [
        { id: "mac", kind: "local", baseUrl: "https://mac.example/v1" },
        { id: "windows", kind: "local", baseUrl: "https://windows.example/v1" },
      ],
      models: { core: { ref: "mac/qwen2.5-7b", localFallback: { ref: "windows/qwen2.5:7b", contextTokens: 16384 }, maxTokens: 512 } },
      market: { fallback: false },
    }), log);
    const response = await router.chat("core", { messages: [{ role: "user", content: "hi" }] });
    expect(response.content).toBe("served by Windows");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://mac.example/v1/chat/completions",
      "https://windows.example/v1/chat/completions",
    ]);

    fetchMock.mockClear();
    await expect(router.chat("core", { messages: [{ role: "user", content: "x".repeat(49_152) }] }))
      .rejects.toThrow("exceeds the fallback context budget");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the standby's fresh loaded context and ignores its advertised maximum", async () => {
    let activeContextLength = 4096;
    let loaded = true;
    const request = { messages: [{ role: "user" as const, content: "x".repeat(15000) }] };
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seen.push(String(url));
      if (String(url).startsWith("https://mac.example/")) return new Response("offline", { status: 503 });
      if (String(url).endsWith("/v1/providers/p-window")) {
        return Response.json({ status: "serving", seenSecondsAgo: 3, models: [
          { id: "qwen2.5:7b", loaded, contextLength: 32768, activeContextLength },
        ] });
      }
      return answer("served by Windows");
    }));
    const router = new ProviderRouter(cfg({
      providers: [
        { id: "mac", kind: "local", baseUrl: "https://mac.example/v1" },
        { id: "windows", kind: "local", baseUrl: "https://windows.example/v1" },
      ],
      models: { core: { ref: "mac/qwen2.5-7b", maxTokens: 512, localFallback: {
        ref: "windows/qwen2.5:7b", contextTokens: 4096, contextUrl: "https://windows.example/v1/providers/p-window",
      } } },
      market: { fallback: false },
    }), log);
    await expect(router.chat("core", request)).rejects.toThrow("exceeds the fallback context budget");
    expect(seen).not.toContain("https://windows.example/v1/chat/completions");
    activeContextLength = 32768;
    expect((await router.chat("core", request)).content).toBe("served by Windows");
    loaded = false;
    await expect(router.chat("core", request)).rejects.toThrow("exceeds the fallback context budget");
  });

  it("shows the market permission in full and never grants it by --yes", () => {
    expect(requiresExactApproval("dynamis.market.use")).toBe(true);
  });

  it("can be told not to use the market", () => {
    const r = new ProviderRouter(cfg({ market: { fallback: false } }), log);
    expect(() => r.resolveTier("core")).toThrow(/No usable LLM provider/);
  });

  it("lets the fallback take only free offers while the economy is off", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).endsWith("/v1/terms")) return new Response(JSON.stringify({ feeBps: 1000, payments: "on" }));
      if (String(url).endsWith("/v1/providers")) {
        return new Response(JSON.stringify({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", buyerTariffs: [{ capability: "chat", price: 0.5 }], models: [{ id: "paid-7b", kind: "chat", loaded: true }] }] }));
      }
      return answer("should not be reached");
    }));
    const r = new ProviderRouter(cfg({ market: { url: "https://dynamis.example" } }), log);
    r.recordMarketConsent(true);
    await expect(r.chat("core", { messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/over budget/);
  });
});

describe("one model, many names", () => {
  it("names the same weights the same whatever the engine calls them", () => {
    for (const id of ["qwen2.5:7b", "qwen2.5-7b-instruct", "mlx-community/Qwen2.5-7B-Instruct-4bit", "qwen2.5-7b-instruct@q4_k_m", "Qwen2.5-7B-Instruct-GGUF"]) {
      expect(modelFamily(id)).toBe("qwen2.5-7b");
    }
    expect(modelFamily("qwen2.5:14b")).not.toBe(modelFamily("qwen2.5:7b"));
    expect(modelFamily("nomic-embed-text:latest")).toBe("nomic-embed-text");
  });

  it("does not let one provider's single success outweigh a much faster provider of the same model", () => {
    const ledger = new OutcomeLedger(dir());
    ledger.add({ at: new Date().toISOString(), provider: "mac", model: "qwen2.5-7b-instruct", taskClass: "tool-use",
      promptTokens: 13_000, outputTokens: 60, seconds: 104, ok: true, reason: "structural" });
    const mac = offer({ provider: "mac", model: "qwen2.5-7b-instruct", tokPerSec: 4.7 });
    const laptop = offer({ provider: "laptop", model: "qwen2.5:7b", loaded: true, prefillTokPerSec: 900, genTokPerSec: 40 });
    const r = rankOffers([mac, laptop], step({ taskClass: "tool-use", needsTools: true, promptTokens: 13_000 }), ledger, { explore: 0 });
    expect(r.ranked[0].offer.provider).toBe("laptop");
    expect(r.ranked[0].parts.quality).toBeCloseTo(r.ranked[1].parts.quality, 5); // the record counts for both names
  });

  it("estimates an unmeasured provider from the speeds it reports itself", () => {
    const reported = expectedSeconds(offer({ prefillTokPerSec: 1000, genTokPerSec: 50 }), step({ promptTokens: 10_000, maxOutputTokens: 300 }), empty);
    expect(reported).toBeLessThan(15);
  });
});
