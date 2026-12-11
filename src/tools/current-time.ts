import type { Tool } from "../types.js";

const CLOCK_QUESTION_RU = /^(?:(?:скажи|покажи)\s+)?(?:какое сегодня число|какая сегодня дата|какая сейчас дата и время|какие сейчас дата и время|какая сейчас дата|сколько сейчас времени|который час|какое сейчас время|дата и время|текущая дата(?: и время)?)(?:\s+(?:в\s+)?(.+))?$/iu;
const CLOCK_QUESTION_EN = /^(?:what(?:'s| is) (?:today's date|the (?:current )?(?:date and time|time|date))|current (?:date and time|date|time))(?:\s+in\s+(.+))?$/i;
const PLACES: Readonly<Record<string, string>> = {
  "париже": "Europe/Paris", "париж": "Europe/Paris", "париже, франция": "Europe/Paris",
  "paris": "Europe/Paris", "paris, france": "Europe/Paris",
  "амстердаме": "Europe/Amsterdam", "амстердам": "Europe/Amsterdam", "amsterdam": "Europe/Amsterdam",
  "utc": "UTC",
};

function defaultZone(): string {
  const zone = process.env.ARGUS_TIME_ZONE?.trim();
  if (zone) {
    try { return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone; }
    catch { /* Invalid host setting: use the explicit UTC default. */ }
  }
  return "UTC";
}

function formatClock(now: Date, zone: string, locale: string) {
  const date = new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "long" }).format(now);
  const time = new Intl.DateTimeFormat(locale, { timeZone: zone, timeStyle: "short", hourCycle: "h23" }).format(now);
  return { date, time, timeZone: zone, utc: now.toISOString() };
}

/** Unambiguous clock questions can be answered directly, before a Telegram prompt reaches a model. */
export function directClockReply(message: string, now = new Date()): string | undefined {
  const clean = message.trim().replace(/[?!]+$/u, "").trimEnd();
  const ru = CLOCK_QUESTION_RU.exec(clean);
  const matched = ru ?? CLOCK_QUESTION_EN.exec(clean);
  if (!matched) return;
  const place = matched[1]?.trim();
  const zone = place ? (PLACES[place.toLowerCase()] ?? (/^[A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.test(place) ? place : undefined)) : defaultZone();
  if (!zone) return;
  try {
    const clock = formatClock(now, zone, ru ? "ru-RU" : "en-GB");
    const placeNames: Record<string, string> = ru
      ? { "Europe/Paris": "Париж", "Europe/Amsterdam": "Амстердам" }
      : { "Europe/Paris": "Paris", "Europe/Amsterdam": "Amsterdam" };
    return `${clock.date}, ${clock.time} (${placeNames[zone] ?? zone}).`;
  } catch { return undefined; }
}

export function currentTimeTool(): Tool {
  return {
    def: {
      name: "current_datetime",
      description: "Read the current date and time from ARGUS's system clock, without using the web. Use this for any current time or date question. Pass an IANA zone such as Europe/Paris.",
      inputSchema: { type: "object", properties: { timeZone: { type: "string", description: "IANA time zone, or omit to use the owner's zone" } } },
    },
    source: { kind: "builtin" },
    run: async (args) => {
      const zone = args.timeZone ?? defaultZone();
      if (typeof zone !== "string" || zone.length > 80) return { ok: false, content: "Use a valid IANA time zone." };
      try {
        const clock = formatClock(new Date(), zone, "en-GB");
        return { ok: true, content: JSON.stringify(clock), data: clock };
      } catch {
        return { ok: false, content: "Use a valid IANA time zone, such as Europe/Paris." };
      }
    },
  };
}
