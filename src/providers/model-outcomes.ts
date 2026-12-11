import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { LLMResponse } from "../types.js";

/**
 * What ARGUS remembers about each model call it bought on the market, so the next choice is made on evidence:
 * one JSON line per attempt in `<stateDir>/model-outcomes.jsonl`. No prompt or answer text is kept.
 */
export interface Outcome {
  at: string;
  /** The offer: provider computer (or seller) and model. */
  provider: string;
  model: string;
  taskClass: string;
  promptTokens: number;
  outputTokens: number;
  seconds: number;
  ok: boolean;
  /** Why it failed, or "verified"/"structural" for a success. */
  reason: string;
}

export interface Record_ {
  attempts: number;
  successes: number;
  /** Seconds per 1000 prompt tokens and per output token, from calls that finished. */
  secPerKPrompt: number | null;
  secPerOutToken: number | null;
  lastFailures: number;
}

const MAX_LINES = 5000;

/**
 * One name for one model whatever the engine calls it. LM Studio says `qwen2.5-7b-instruct`, Ollama `qwen2.5:7b`, a
 * Hugging Face repo `mlx-community/Qwen2.5-7B-Instruct-4bit`: the same weights. Counting them apart gave one
 * provider's single success to "a better model" (2026-12-11, the pilot Mac against the laptop).
 * Drops the publisher, `:latest`, packaging (mlx, gguf), quantisation and the instruct/chat suffix.
 */
export function modelFamily(id: string): string {
  let s = id.toLowerCase().split("/").pop() ?? id.toLowerCase();
  s = s.replace(/:latest$/, "").replace(/[:_\s@]+/g, "-");
  s = s.replace(/(^|-)q\d(-k)?(-[sml])?(?=-|$)/g, "$1").replace(/(^|-)q\d-\d(?=-|$)/g, "$1");
  const drop = /^(instruct|chat|it|mlx|gguf|awq|gptq|fp16|bf16|\d+bit|q\d(-k)?(-[sml])?|q\d-\d)$/;
  return s.split("-").filter((t) => t && !drop.test(t)).join("-");
}

/** Judge a finished call by what can be checked without reading it: non-empty, well-formed tool calls, not cut off. */
export function structuralOutcome(res: LLMResponse, toolsOffered: boolean): { ok: boolean; reason: string } {
  if (res.stopReason === "error") return { ok: false, reason: "error" };
  if (res.stopReason === "length") return { ok: false, reason: "cut off at max tokens" };
  for (const call of res.toolCalls) {
    if (!call.name || call.name === "unknown") return { ok: false, reason: "tool call without a name" };
    if (call.arguments === null || typeof call.arguments !== "object" || Array.isArray(call.arguments)) {
      return { ok: false, reason: "tool call arguments are not an object" };
    }
  }
  if (!toolsOffered && res.toolCalls.length > 0) return { ok: false, reason: "tool call when no tools were offered" };
  if (!res.content.trim() && res.toolCalls.length === 0) return { ok: false, reason: "empty answer" };
  return { ok: true, reason: "structural" };
}

export class OutcomeLedger {
  private readonly path: string;
  private rows: Outcome[] = [];

  constructor(stateDir: string) {
    this.path = join(stateDir, "model-outcomes.jsonl");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.path) || statSync(this.path).size > 50 * 1024 * 1024) return;
    const lines = readFileSync(this.path, "utf8").split("\n").filter(Boolean).slice(-MAX_LINES);
    for (const line of lines) {
      try {
        const row = JSON.parse(line) as Outcome;
        if (typeof row.provider === "string" && typeof row.model === "string" && typeof row.ok === "boolean") this.rows.push(row);
      } catch {
        // a torn last line after a crash: skip it
      }
    }
  }

  add(row: Outcome): void {
    this.rows.push(row);
    if (this.rows.length > MAX_LINES) this.rows.splice(0, this.rows.length - MAX_LINES);
    try {
      mkdirSync(join(this.path, ".."), { recursive: true, mode: 0o700 });
      appendFileSync(this.path, JSON.stringify(row) + "\n", { mode: 0o600 });
    } catch {
      // the ledger is advisory: a read-only state dir must not stop the call
    }
  }

  private summarise(rows: Outcome[]): Record_ {
    let successes = 0;
    let promptSec = 0;
    let promptK = 0;
    let outSec = 0;
    let outTok = 0;
    for (const r of rows) {
      if (!r.ok) continue;
      successes++;
      // Split a call's time between prompt and output in proportion to a rough cost (one output token ≈ 30 prompt tokens).
      const weight = r.promptTokens + 30 * r.outputTokens;
      // A short prompt's time is mostly fixed delay (queue, first token), not prompt speed: it would make a model look
      // ten times slower than it is on a long prompt. Only calls with at least 1000 prompt tokens measure speed.
      if (weight > 0 && r.seconds > 0 && r.promptTokens >= 1000) {
        promptSec += (r.seconds * r.promptTokens) / weight;
        promptK += r.promptTokens / 1000;
        outSec += (r.seconds * 30 * r.outputTokens) / weight;
        outTok += r.outputTokens;
      }
    }
    let lastFailures = 0;
    for (let i = rows.length - 1; i >= 0 && rows[i]?.ok === false; i--) lastFailures++;
    return {
      attempts: rows.length,
      successes,
      secPerKPrompt: promptK > 0 ? promptSec / promptK : null,
      secPerOutToken: outTok > 0 ? outSec / outTok : null,
      lastFailures,
    };
  }

  /** How this model has done on this kind of step, across every provider that served it under any name. */
  forModel(model: string, taskClass: string): Record_ {
    const family = modelFamily(model);
    return this.summarise(this.rows.filter((r) => r.taskClass === taskClass && modelFamily(r.model) === family));
  }

  /** How this provider has done, any model, any step: reliability and speed. */
  forProvider(provider: string, model?: string): Record_ {
    return this.summarise(this.rows.filter((r) => r.provider === provider && (model === undefined || r.model === model)));
  }

  /** When this provider last failed, for the cool-down after repeated failures. */
  lastFailureAt(provider: string): number {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const row = this.rows[i];
      if (row && row.provider === provider && !row.ok) return Date.parse(row.at) || 0;
    }
    return 0;
  }
}
