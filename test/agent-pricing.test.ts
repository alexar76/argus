import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { Agent } from "../src/core/agent.js";
import { createLogger } from "../src/logger.js";
import { JsonMemoryStore } from "../src/memory/store.js";
import { ProviderRouter } from "../src/providers/router.js";

it.each([
  { key: undefined, baseUrl: "http://127.0.0.1:11434/v1", model: "llama3.1", costUsd: 0 },
  { key: "fixture-key", baseUrl: "https://provider.example/v1", model: "cloud-model", costUsd: 0.0045 },
])("meters $model at its configured rate", async ({ key, baseUrl, model, costUsd }) => {
  const stateDir = await mkdtemp(join(tmpdir(), "argus-pricing-"));
  vi.stubEnv("ARGUS_TEST_PRICING_KEY", key);
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    model,
    choices: [{ message: { content: "Hello" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1000, completion_tokens: 100 },
  }));
  vi.stubGlobal("fetch", fetchMock);

  try {
    const configPath = join(stateDir, "argus.config.json");
    await writeFile(configPath, JSON.stringify({
      stateDir,
      providers: [
        { id: "cloud", kind: "openai", baseUrl: "https://provider.example/v1", apiKeyEnv: "ARGUS_TEST_PRICING_KEY" },
        { id: "local", kind: "local", baseUrl: "http://127.0.0.1:11434/v1" },
      ],
      models: {
        core: { ref: "cloud/cloud-model", pricing: { inputPerM: 3, outputPerM: 15 } },
        triage: { ref: "local/llama3.1", pricing: { inputPerM: 0, outputPerM: 0 } },
      },
    }));
    const { config } = loadConfig(configPath);
    const log = createLogger("agent-pricing-test", "error");
    const router = new ProviderRouter(config, log);
    const memory = new JsonMemoryStore(join(stateDir, "memory"));
    const agent = new Agent({ config, router, memory, log, tools: [] });

    const result = await agent.run("Say hello.");

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `${baseUrl}/chat/completions`,
      expect.objectContaining({ body: expect.stringContaining(`"model":"${model}"`) }),
    );
    expect(result.outcome).toBe("success");
    expect(result.meter).toMatchObject({ inputTokens: 1000, outputTokens: 100, costUsd });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(stateDir, { recursive: true, force: true });
  }
});
