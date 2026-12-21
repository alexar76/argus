import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cannotTakeStep, chatWithModelFallback } from "../src/providers/model-fallback.js";
import { ModelHttpError } from "../src/providers/model-usage.js";
import { ProviderRouter } from "../src/providers/router.js";
import type { LLMRequest, LLMResponse, Provider } from "../src/types.js";

const log = { debug: () => {}, info: () => {}, warn: vi.fn(), error: () => {} } as any;
const ok = (content: string): LLMResponse => ({ content, toolCalls: [], usage: { inputTokens: 10, outputTokens: 2, cachedInputTokens: 0 }, stopReason: "stop", model: "m" });
const req: LLMRequest = { model: "auto", messages: [{ role: "user", content: "hi" }] };
const fallback = { ref: "deepseek/deepseek-flash", pricing: { inputPerM: 0.1, outputPerM: 0.4 } };

function provider(id: string, chat: (r: LLMRequest) => Promise<LLMResponse>): Provider {
  return { id, kind: "openai", chat: vi.fn(chat) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cannotTakeStep", () => {
  it("counts outages and an empty market, not a request the model refused", () => {
    expect(cannotTakeStep(new Error("market: no offer can take this tool-use step (qwen: no function calling)"))).toBe(true);
    expect(cannotTakeStep(new Error("market: trusted provider catalogue is unavailable"))).toBe(true);
    expect(cannotTakeStep(new ModelHttpError("market:p1", 503, "busy", null))).toBe(true);
    expect(cannotTakeStep(new ModelHttpError("market:p1", 429, "slow down", null))).toBe(true);
    expect(cannotTakeStep(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))).toBe(true);
    expect(cannotTakeStep(Object.assign(new Error("timed out"), { name: "TimeoutError" }))).toBe(true);
    expect(cannotTakeStep(new ModelHttpError("deepseek", 400, "bad request", null))).toBe(false);
    expect(cannotTakeStep(new ModelHttpError("deepseek", 401, "unauthorized", null))).toBe(false);
    expect(cannotTakeStep(new Error("No usable LLM provider"))).toBe(false);
  });
});

describe("chatWithModelFallback", () => {
  it("runs the fallback model when the primary cannot take the step, and names it for the meter", async () => {
    const primary = provider("dynamis-trusted", async () => { throw new Error("market: no offer can take this tool-use step"); });
    const deepseek = provider("deepseek", async () => ok("from deepseek"));
    const res = await chatWithModelFallback(primary, req, fallback, new Map([["deepseek", deepseek]]), log);
    expect(res.content).toBe("from deepseek");
    expect(res.servedBy).toEqual({ ref: "deepseek/deepseek-flash", pricing: fallback.pricing });
    expect(deepseek.chat).toHaveBeenCalledWith(expect.objectContaining({ model: "deepseek-flash" }));
  });

  it("does not silently send private context to a remote fallback API", async () => {
    const primary = provider("dynamis-trusted", async () => { throw new Error("market: no eligible provider"); });
    const remote = provider("deepseek", async () => ok("unexpected"));
    await expect(chatWithModelFallback(primary, { ...req, sensitivity: "private" }, fallback, new Map([["deepseek", remote]]), log)).rejects.toThrow("no eligible provider");
    expect(remote.chat).not.toHaveBeenCalled();
  });

  it("leaves a primary answer alone", async () => {
    const primary = provider("dynamis-trusted", async () => ok("from the GPU"));
    const deepseek = provider("deepseek", async () => ok("from deepseek"));
    const res = await chatWithModelFallback(primary, req, fallback, new Map([["deepseek", deepseek]]), log);
    expect(res.content).toBe("from the GPU");
    expect(res.servedBy).toBeUndefined();
    expect(deepseek.chat).not.toHaveBeenCalled();
  });

  it("does not retry a refused request, a secret step, an aborted one or a missing fallback provider", async () => {
    const deepseek = provider("deepseek", async () => ok("from deepseek"));
    const providers = new Map([["deepseek", deepseek]]);
    const bad = provider("p", async () => { throw new ModelHttpError("p", 400, "bad", null); });
    await expect(chatWithModelFallback(bad, req, fallback, providers, log)).rejects.toThrow(/HTTP 400/);
    const down = provider("p", async () => { throw new ModelHttpError("p", 503, "down", null); });
    await expect(chatWithModelFallback(down, { ...req, sensitivity: "secret" }, fallback, providers, log)).rejects.toThrow(/HTTP 503/);
    const aborted = new AbortController();
    aborted.abort();
    await expect(chatWithModelFallback(down, { ...req, signal: aborted.signal }, fallback, providers, log)).rejects.toThrow(/HTTP 503/);
    await expect(chatWithModelFallback(down, req, fallback, new Map(), log)).rejects.toThrow(/HTTP 503/);
    await expect(chatWithModelFallback(down, req, undefined, providers, log)).rejects.toThrow(/HTTP 503/);
    await expect(chatWithModelFallback(down, req, { ref: "no-slash" }, providers, log)).rejects.toThrow(/HTTP 503/);
    expect(deepseek.chat).not.toHaveBeenCalled();
  });
});

describe("ProviderRouter with a fallback model", () => {
  it("sends a tool step to DeepSeek when no DYNAMIS offer has function calling", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === "https://dynamis.example/v1/providers") {
        return new Response(JSON.stringify({ providers: [{ id: "p1", url: "https://dynamis.example/p/p1/", status: "serving",
          models: [{ id: "qwen3.5-9b", kind: "chat", loaded: true, tools: false }] }] }));
      }
      if (u === "https://dynamis.example/v1/terms") return new Response(JSON.stringify({ payments: "off" }));
      if (u === "https://api.deepseek.com/v1/chat/completions") {
        expect(JSON.parse(String(init?.body)).model).toBe("deepseek-flash");
        return new Response(JSON.stringify({ model: "deepseek-flash", choices: [{ message: { content: "391" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 100, completion_tokens: 5 } }));
      }
      throw new Error(`unexpected fetch ${u}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    const router = new ProviderRouter({
      mode: "live", stateDir: mkdtempSync(join(tmpdir(), "argus-fb-")), economy: { enabled: false },
      providers: [
        { id: "dynamis-trusted", kind: "market", baseUrl: "https://dynamis.example" },
        { id: "deepseek", kind: "openai", baseUrl: "https://api.deepseek.com/v1", apiKeyEnv: "DEEPSEEK_API_KEY" },
      ],
      market: { fallback: false, explore: 0 },
      models: { core: { ref: "dynamis-trusted/auto", maxTokens: 512, fallback } },
    } as any, log);
    const res = await router.chat("core", { messages: [{ role: "user", content: "17*23?" }],
      tools: [{ name: "calc", description: "arithmetic", parameters: { type: "object", properties: {} } }] });
    expect(res.content).toBe("391");
    expect(res.servedBy?.ref).toBe("deepseek/deepseek-flash");
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("https://dynamis.example/p/"))).toBe(false);
  });
});
