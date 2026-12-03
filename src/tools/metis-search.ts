import type { Tool } from "../types.js";

export function buildMetisSearch(endpoint: string): Tool {
  return {
    source: { kind: "builtin" },
    def: {
      name: "web_search",
      description: "Search the public web with METIS and return up to five source links and excerpts.",
      inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 500 } }, required: ["query"], additionalProperties: false },
    },
    async run(args, ctx) {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      if (!query || query.length > 500) return { ok: false, content: "Search needs a query of 1–500 characters." };
      const deadline = AbortSignal.timeout(14_000);
      try {
        const response = await fetch(endpoint, { method: "POST", redirect: "error",
          headers: { "content-type": "application/json" }, body: JSON.stringify({ query }),
          signal: ctx.signal ? AbortSignal.any([ctx.signal, deadline]) : deadline });
        if (!response.ok) { await response.body?.cancel(); throw new Error(); }
        const data = await response.json() as { sources?: {url: string; title: string}[]; excerpts?: string };
        if (!Array.isArray(data.sources) || typeof data.excerpts !== "string") throw new Error();
        const sources = data.sources.slice(0, 5).filter(item => {
          try {
            const url = new URL(item.url);
            return typeof item.title === "string" && item.url.length <= 2000 &&
              ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
          } catch { return false; }
        }).map(({ title, url }) => ({ title: title.slice(0, 240), url }));
        return {ok: true, content: JSON.stringify({ sources, excerpts: data.excerpts.slice(0, 6500) }), data: { sources }};
      } catch {
        return {ok: false, content: "Web search is temporarily unavailable."};
      }
    },
  };
}
