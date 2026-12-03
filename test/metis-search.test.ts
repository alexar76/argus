import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/logger.js";
import { buildMetisSearch } from "../src/tools/metis-search.js";

const endpoint = "http://search:8789/search";
const tool = buildMetisSearch(endpoint);
const context = { log: createLogger("metis-test", "error") };

describe("personal METIS search", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the query alone and exposes the provider's source links", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      sources: [{ title: "Timetable", url: "https://example.org/bus" },
        { title: "Unsupported protocol", url: "file:///tmp/test" }],
      excerpts: "Bus timetable",
    }));
    vi.stubGlobal("fetch", fetch);
    const result = await tool.run({ query: " bus ", history: "private conversation" }, context);
    expect(fetch).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      body: JSON.stringify({ query: "bus" }), redirect: "error",
    }));
    expect(result.data).toEqual({sources: [{title: "Timetable", url: "https://example.org/bus"}]});
  });

  it("declines an oversized query and reports provider failure without forwarding its body", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("internal details", {status: 503}));
    vi.stubGlobal("fetch", fetch);
    expect((await tool.run({query: "x".repeat(501)}, context)).ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    const result = await tool.run({query: "bus"}, context);
    expect(result.ok).toBe(false);
    expect(result.content).not.toContain("internal details");
  });
});
