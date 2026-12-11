import { afterEach, describe, expect, it, vi } from "vitest";
import { currentTimeTool, directClockReply } from "../src/tools/current-time.js";
import { TelegramBot } from "../src/telegram/bot.js";
import { createLogger } from "../src/logger.js";

const now = new Date("2026-12-11T08:29:00Z");
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("current date and time", () => {
  it("uses the requested time zone and the owner's clock default", () => {
    vi.stubEnv("ARGUS_TIME_ZONE", "Europe/Amsterdam");
    expect(directClockReply("какое сегодня число?", now)).toContain("09:29 (Амстердам)");
    expect(directClockReply("какая сейчас дата и время в Париже, Франция?", now)).toContain("09:29 (Париж)");
    expect(directClockReply("What is the current time in UTC?", now)).toContain("08:29 (UTC)");
    expect(directClockReply("Какая погода сегодня в Париже?", now)).toBeUndefined();
  });

  it("answers a direct Telegram clock question without calling the model", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const run = vi.fn();
    const bot = new TelegramBot({ token: "test", stateDir: ".", ownerId: 123, log: createLogger("clock", "error"), agent: {run} });
    const api = vi.spyOn(bot as any, "api").mockResolvedValue(undefined);
    await bot["onMessage"]({
      message_id: 1, from: { id: 123 }, chat: { id: 123, type: "private" }, text: "Сколько сейчас времени в Париже?",
    });
    expect(run).not.toHaveBeenCalled();
    expect(api.mock.calls[0]?.[1]).toMatchObject({text: expect.stringContaining("09:29 (Париж)")});
    const tool = currentTimeTool();
    expect((await tool.run({timeZone: "Europe/Paris"}, {log: createLogger("clock", "error")})).data)
      .toMatchObject({time: "09:29", timeZone: "Europe/Paris"});
  });
});
