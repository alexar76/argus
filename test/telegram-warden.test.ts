import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Warden, type McpServerRef } from "@aimarket/warden";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { JsonMemoryStore } from "../src/memory/store.js";
import { applyMcpPin, reviewMcpPin } from "../src/mcp/pin-review.js";
import type { Runtime } from "../src/runtime.js";
import { TelegramBot } from "../src/telegram/bot.js";

const server: McpServerRef = {
  id: "aimarket-web", name: "AIMarket", transport: "http", url: "https://modelmarket.dev/mcp",
};
const makeTool = (description: string) => ({
  name: "market_search", description, inputSchema: { type: "object" as const, properties: {} },
});
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { force: true, recursive: true });
  vi.useRealTimers();
});

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "argus-telegram-pin-"));
  scratch.push(dir);
  const config = loadConfig().config;
  config.mcp.servers = [server];
  const memory = new JsonMemoryStore(dir);
  const warden = Warden.create({ policy: config.warden, store: memory });
  await warden.approve(server, [makeTool("old text")]);
  const readTools = vi.fn(async () => ({ tools: [makeTool("updated text")], verdict: { allow: true } }));
  const connect = vi.fn(async () => {});
  const rt = { config, memory, warden, host: { review: readTools, connect } } as unknown as Runtime;
  return { dir, rt, readTools, connect };
}

describe("Telegram WARDEN review", () => {
  it("shows both definitions and refuses revisions that changed before confirmation", async () => {
    const { rt, readTools, connect } = await setup();
    const shown = (await reviewMcpPin(rt, server.id))!;
    expect(shown.preview).toContain("old text");
    expect(shown.preview).toContain("updated text");
    readTools.mockResolvedValueOnce({ tools: [makeTool("third revision")], verdict: { allow: true } });
    expect(await applyMcpPin(rt, shown)).toBe("retry");
    expect(connect).not.toHaveBeenCalled();
    expect((await rt.memory.getPin(server.id))?.tools?.[0]?.description).toBe("old text");
    expect(await applyMcpPin(rt, shown)).toBe("connected");
    expect(connect).toHaveBeenCalledExactlyOnceWith(server);
    expect((await rt.memory.getPin(server.id))?.tools?.[0]?.description).toBe("updated text");
  });

  it("requires the private owner and consumes a confirmation once", async () => {
    const { rt, dir, connect } = await setup();
    const run = vi.fn();
    const bot = new TelegramBot({
      token: "test", stateDir: dir, ownerId: 123, log: createLogger("test", "error"), agent: { run },
      pins: { review: id => reviewMcpPin(rt, id), apply: review => applyMcpPin(rt, review) },
    });
    const api = vi.spyOn(bot as any, "api").mockResolvedValue(undefined);
    const message = { message_id: 1, from: { id: 123 }, chat: { id: 123, type: "private" }, text: "/warden_review aimarket-web" };
    await bot["onMessage"](message);
    const payload = api.mock.calls.find(([method, args]) =>
      method === "sendMessage" && (args as any).reply_markup)?.[1] as any;
    const action = payload.reply_markup.inline_keyboard[0][0].callback_data;
    const cb = { id: "confirm", from: { id: 123 }, message, data: action };
    await bot["onCallback"]({ ...cb, from: { id: 456 } });
    await bot["onCallback"]({ ...cb, message: { ...message, chat: { id: -10, type: "group" } } });
    expect(connect).not.toHaveBeenCalled();
    await Promise.all([bot["onCallback"](cb), bot["onCallback"](cb)]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});
