import { pinToolsHash, serverIdentityHash, Warden } from "@aimarket/warden";
import type { PinnedServer } from "@aimarket/warden";
import type { Runtime } from "../runtime.js";

type ToolDefinition = NonNullable<PinnedServer["tools"]>[number];

export interface McpPinReview {
  id: string;
  previous: string;
  identity: string;
  definitions: string;
  preview: string;
}

function show(tool: ToolDefinition | undefined): string {
  return tool ? JSON.stringify(tool, null, 2).replace(/[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) : "(absent)";
}

function changes(oldTools: ToolDefinition[], newTools: ToolDefinition[]): string {
  const old = new Map(oldTools.map((tool) => [tool.name, tool]));
  const current = new Map(newTools.map((tool) => [tool.name, tool]));
  const entries: string[] = [];
  for (const name of new Set([...old.keys(), ...current.keys()])) {
    const before = old.get(name);
    const after = current.get(name);
    if (before && after && pinToolsHash([before]) === pinToolsHash([after])) continue;
    entries.push(`Previous definition\n${show(before)}\nCurrent definition\n${show(after)}`);
  }
  return entries.join("\n\n");
}

/** A configured HTTP server qualifies only if its current launch identity was already approved. */
export async function telegramPinTarget(rt: Runtime, id: string) {
  const policy = rt.config.warden;
  const server = rt.config.mcp.servers.find((entry) => entry.id === id && !entry.catalog);
  if (!server || server.transport === "stdio" || !policy.pinToolDefs || policy.approvers?.length) return;
  // Read the persisted snapshot again, including changes made by the host CLI.
  const pin = await rt.memory.getPin(id);
  const identity = serverIdentityHash(server);
  if (pin?.identityHash === identity) return { server, pin, identity };
}

async function observe(rt: Runtime, id: string) {
  const target = await telegramPinTarget(rt, id);
  if (!target) throw new Error("Review this server or launch identity at the host terminal.");
  const { server, pin, identity } = target;
  const policy = rt.config.warden;
  const reviewer = Warden.create({ policy: { ...policy, requireApproval: false }, threatFeed: rt.threatFeed,
    store: { getPin: async () => undefined, putPin: async () => {} } });
  const { tools, verdict } = await rt.host.review(server, reviewer);
  if (!verdict.allow) throw new Error("WARDEN blocked this server on checks other than pinning.");
  const definitions = pinToolsHash(tools);
  const latest = await rt.memory.getPin(id);
  if (latest?.approvedAt !== pin.approvedAt || latest.toolsHash !== pin.toolsHash || latest.identityHash !== pin.identityHash) {
    throw new Error("The pin changed during review. Run /warden_review again.");
  }
  return { server, tools, pin, identity, definitions,
    previous: JSON.stringify([pin.approvedAt, pin.toolsHashVersion, pin.toolsHash, pin.approvalMode]) };
}

export async function reviewMcpPin(rt: Runtime, id: string): Promise<McpPinReview | undefined> {
  const { pin, identity, definitions, previous, tools } = await observe(rt, id);
  if (pin.toolsHashVersion === 2 && pin.toolsHash === definitions && (!rt.config.warden.requireApproval || pin.approvalMode === "operator")) return;
  const detail = changes(pin.tools ?? [], tools) || "The definitions match. WARDEN will update the pin format.";
  if (detail.length > 12_000) throw new Error("The changes are too large for Telegram. Review them at the host terminal.");
  const preview = `WARDEN review for ${id}\nTool definitions SHA-256 ${definitions}\n\n${detail}`;
  return { id, previous, identity, definitions, preview };
}

export async function applyMcpPin(rt: Runtime, review: McpPinReview): Promise<"connected" | "retry" | "saved"> {
  const { server, tools, identity, definitions, previous } = await observe(rt, review.id);
  if (identity !== review.identity || definitions !== review.definitions || previous !== review.previous) return "retry";
  await rt.warden.approve(server, tools, "operator");
  try {
    await rt.host.connect(server);
    return "connected";
  } catch {
    return "saved";
  }
}
