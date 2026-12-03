import type { ArgusConfig } from "../../config.js";
import { egressPosture, productionMode } from "../../config.js";
import { createLogger } from "../../logger.js";
import { Runtime } from "../../runtime.js";
import { keystoreLabel } from "./keystore.js";
import { describeSandbox } from "../../mcp/sandbox.js";
import { secretHandoffLabel } from "../../secret-handoff.js";

export async function cmdDoctor(config: ArgusConfig, path?: string): Promise<number> {
  const log = createLogger("argus", "error");
  const rt = await Runtime.create(config, log);
  const w = rt.wallet();
  const lines = [
    "ARGUS doctor",
    `  config:     ${path ?? "(defaults — no argus.config.json found)"}`,
    `  mode:       ${config.mode}  (live=Base mainnet · uni=Universe sim · test=mocks)`,
    `  crypto:     ${config.cryptoEnabled ? "ENABLED (wallet/chain/payments on)" : "OFF — default; no blockchain required (ARGUS_CRYPTO_ENABLED=1 to enable)"}`,
    `  providers:  ${rt.router.list().join(", ") || "(none — set an API key or run Ollama)"}`,
    `  models:     core=${config.models.core.ref}  triage=${config.models.triage?.ref ?? "-"}  heavy=${config.models.heavy?.ref ?? "-"}`,
    `  budget:     $${config.budget.maxUsdPerTask}/task · ${config.budget.maxSteps} steps · ${config.budget.maxToolCalls} tools`,
    `  warden:     blockAt=${config.warden.blockAtSeverity} pin=${config.warden.pinToolDefs} allowUndeclared=${config.warden.allowUnknownServers} oracle=${config.warden.oracleFamilyUrl}`,
    `  hardened:   ${productionMode() ? "AIFACTORY_PROD=1 — laptop defaults tightened wherever argus.config.json is silent" : "no (AIFACTORY_PROD unset)"}`,
    `  egress:     ${egressPosture(config).label}`,
    `  mcp:        ${config.mcp.servers.length} server(s), ${config.mcp.catalogs.length} catalog(s)`,
    `  sandbox:    ${describeSandbox(config.mcp.servers, {
      settings: config.mcp.sandbox, stateDir: config.stateDir, memoryDir: config.memory.dir,
      configPath: config.configPath, production: productionMode(),
    }).join("\n              ")}`,
    `  secrets:    ${secretHandoffLabel()}`,
    `  economy:    ${rt.paymentRail === "mandate"
      ? `ON · mandate ${rt.mandate()!.digest.slice(0, 19)}… (owner pays, owner's limits) · hub ${config.economy.hubUrl}`
      : rt.economyEnabled ? `ON · wallet ${w?.short} · hub ${config.economy.hubUrl}` : "OFF (autonomous — no ARGUS_WALLET_KEY or ARGUS_MANDATE_FILE)"}`,
    `  keystore:   ${keystoreLabel(config.stateDir)}`,
    `  telegram:   ${process.env.ARGUS_TELEGRAM_TOKEN ? `token set · owner ${process.env.ARGUS_TELEGRAM_OWNER_ID ?? config.telegram.ownerId ?? "(set an owner ID for new bots)"}` : "off (no ARGUS_TELEGRAM_TOKEN)"}`,
    `  http:       ${config.http.enabled ? `:${config.http.port} · /ask ${process.env.ARGUS_HTTP_TOKEN ? "token-gated" : "disabled"}` : "off"}`,
    `  memory:     ${config.memory.dir}`,
  ];
  console.log(lines.join("\n"));
  await rt.dispose();
  return rt.router.available ? 0 : 1;
}
