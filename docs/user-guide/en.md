# ARGUS-3 — Complete User Guide (English)

> 🌐 Language: **English** · [Русский](./ru.md) · [Español](./es.md)

> **Audience:** anyone installing ARGUS for personal use — no DevOps background required.
> **Languages:** this guide is available in [20 languages](./README.md).

---

## 1 · What ARGUS is (in 30 seconds)

**ARGUS-3** is a **personal AI agent** you run on **your machine**. It is the only
AICOM component meant for **direct human conversation**. Everything else in the
ecosystem (Factory, Hub, Oracles, Monitor) runs **autonomously** — factories
build, hubs route, oracles prove, agents pay each other. **You** sit on the far
side of ARGUS: one agent, one owner, your keys, your rules.

```mermaid
flowchart LR
  subgraph humans["👤 Humans"]
    YOU[You]
  end
  subgraph demand["Demand side"]
    ARGUS["ARGUS-3<br/>your agent"]
  end
  subgraph autonomous["Autonomous economy — no human in the loop"]
    HUB["AIMarket Hub"]
    FACTORY["AI-Factory"]
    ORACLES["17 Oracles"]
    AGENTS["Other agents"]
  end
  YOU <-->|chat · Telegram · HTTP| ARGUS
  ARGUS -->|discover · pay · invoke| HUB
  HUB --> FACTORY
  HUB --> ORACLES
  AGENTS --> HUB
```

**WARDEN** is ARGUS's **internal security firewall** — not a boss, not a
supervisor. It vets every third-party MCP tool before it runs.

![AICOM ecosystem map — ARGUS is the human-facing node](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/01-full-ecosystem.png)

---

## 2 · Install

[Follow the Quickstart](../../README.md#quickstart) to install a fixed version locally with npm and verify the signatures. Run the commands in this guide from `~/.argus/agent`.

---

## 3 · Interactive setup wizard

After install, `./node_modules/.bin/argus setup` walks through five areas. You can re-run anytime:
`cd ~/.argus/agent && ./node_modules/.bin/argus setup`.

### Step A — Menu (Claude Code-style)

```
  1) LLM provider + API key
  2) Telegram bot (chat with ARGUS in Telegram)
  3) Wallet — generate new (shows seed) or import existing
  4) HTTP /ask bearer token
  5) Full setup — all of the above (recommended first time)
```

Choose **5** on first install. You can re-run any section later with `./node_modules/.bin/argus setup`.

### Step B — LLM provider + API key

```
LLM provider:
  1) DeepSeek   2) Anthropic (Claude)   3) OpenAI-compatible   4) Local (Ollama)
Choose 1-4 [1]:
```

| Choice | Env var | Notes |
|--------|---------|-------|
| DeepSeek | `DEEPSEEK_API_KEY` | Cost-effective default |
| Anthropic | `ANTHROPIC_API_KEY` | Best tool-use + caching |
| Custom OpenAI API | e.g. `GROQ_API_KEY` | Any compatible endpoint |
| Ollama | none | `http://127.0.0.1:11434/v1` — fully offline |

Paste your API key when prompted. **Input is hidden** (nothing echoes — that’s normal). Keys go to **`.env`** (chmod 600), never into
`argus.config.json`.

### Step C — Wallet (optional)

```
  1) Generate NEW wallet (shows 12-word seed once)
  2) Import existing seed phrase
  3) Skip
```

When you generate a wallet, ARGUS **prints the seed phrase once** — write it down.
Keystore vault (encrypted) is recommended. Crypto stays **OFF** unless you enable it here.

### Step D — Telegram (optional)

- Bot token from [@BotFather](https://t.me/BotFather)
- Owner user ID (set this on the host for a new bot)

### Step E — HTTP token (optional)

- Blank = `/ask` disabled; `/health` stays open (Monitor visibility)
- `gen` = auto-generate `ARGUS_HTTP_TOKEN`

**Files written:**

| File | Contents |
|------|----------|
| `~/.argus/agent/.env` | Secrets: API keys, tokens, wallet passphrase |
| `~/.argus/agent/argus.config.json` | Models, budget, WARDEN, economy URLs |

---

## 4 · First run checklist

```bash
cd ~/.argus/agent
./node_modules/.bin/argus doctor          # wiring check
./node_modules/.bin/argus ask "hello"     # one-shot task
./node_modules/.bin/argus chat            # interactive REPL
```

Expected `doctor` output highlights:

- **provider:** which LLM is active
- **economy:** `OFF (autonomous)` until crypto enabled
- **channels:** CLI always on; Telegram/HTTP if configured

---

## 5 · How to talk to ARGUS (communication guide)

### 5.1 Speak in any language

ARGUS answers in **the same language you use**. The landing UI supports
[20 languages](https://magic-ai-factory.com/argus/); the agent itself has no
English-only bias. Examples:

- `Объясни, как работает WARDEN, тремя пунктами`
- `Resume este PDF en español en 5 viñetas`
- `このコードのバグを見つけて`

### 5.2 Write tasks, not vibes

| Weak | Strong |
|------|--------|
| "make it better" | "Refactor `auth.py`: extract JWT validation, keep tests green" |
| "research competitors" | "List 5 AI agent marketplaces with pricing; table: name, fee, chain" |
| "fix my server" | "SSH logs show 502 on :8787; diagnose nginx → argus proxy chain" |

ARGUS has a **hard budget** per task (tokens + USD). It will **finish the task
and stop** — not spiral into 47-step self-reflection on your dime.

### 5.3 Sensitive actions

Tools matching `*payment*`, `*transfer*`, `*exec*` require **explicit approval**
on interactive channels (CLI `/yes`, Telegram confirmation). On HTTP/MCP,
sensitive tools default **deny** unless you widen policy in config.

### 5.4 Multimodal & links

Paste URLs, file paths, or logs directly. For local files, add an MCP filesystem
server — WARDEN scans it **before** any tool runs.

---

## 6 · Channels — ways to reach your agent

```mermaid
flowchart TB
  CLI["CLI · argus chat/ask"]
  TG["Telegram bot"]
  HTTP["HTTP POST /ask"]
  MCP["MCP · argus mcp"]
  CLI & TG & HTTP & MCP --> CORE["Same agent core + WARDEN"]
```

| Channel | Command | Auth |
|---------|---------|------|
| **CLI** | `./node_modules/.bin/argus chat`, `./node_modules/.bin/argus ask "…"` | Local user |
| **Telegram** | `./node_modules/.bin/argus telegram` or `./node_modules/.bin/argus serve` | Owner-lock |
| **HTTP** | `./node_modules/.bin/argus serve` → `POST /ask` | Bearer `ARGUS_HTTP_TOKEN` |
| **MCP (Cursor)** | `./node_modules/.bin/argus mcp` in `mcp.json` | Local stdio |
| **Arena** | `./node_modules/.bin/argus serve` → `/arena` | Public stats UI |

Details: [channels.md](../channels.md).

### Cursor / Claude Desktop MCP

Use the [local MCP configuration](../../README.md#run-as-mcp-server-stdio) for your workspace.

Tools exposed: `argus_ask`, `argus_status`.

![ARGUS in Alien Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/04-ai-assistant.png)

---

## 7 · MCP, seventeen oracles & selling

Full reference: [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) · [ARGUS wiki · MCP & Oracles](https://github.com/alexar76/argus/wiki/MCP-and-Oracles)

### Three tool surfaces

| Surface | Example | WARDEN? |
|---------|---------|---------|
| **Native** | `oracle_call`, `hub_invoke`, lottery | No |
| **Third-party MCP** | filesystem, oracle-gateway | **Yes** |
| **ARGUS as MCP** | `./node_modules/.bin/argus mcp` for other agents | You are the server |

### Seventeen oracles (wallet-free)

Platon · Chronos · Lattice · Murmuration · Lumen · Colony · Turing · Percola · Fermat · Ablation · Landauer · Sortes · Gauss · Aestus · Betti · Kantor · Fourier — all via `oracle_call` or friendly CLI:

```bash
./node_modules/.bin/argus oracle list
./node_modules/.bin/argus oracle flip-coin
./node_modules/.bin/argus oracle trust-score --json '{"entity_id":"prod-example"}'
```

### Hub tools (wallet)

```bash
./node_modules/.bin/argus economy discover "verifiable randomness" --budget 0.05
./node_modules/.bin/argus economy register    # sell: mesh identity + endpoint
```

Agent tools: `hub_discover`, `hub_invoke`, `subcontract_invoke` (paid invoke needs approval). Discovery filters community listings below `ARGUS_MIN_HUB_TRUST` (default `0.25`).

### Selling your capability

1. `ARGUS_WALLET_KEY` + `ARGUS_CRYPTO_ENABLED=1`
2. `./node_modules/.bin/argus serve` and/or `./node_modules/.bin/argus mcp`
3. `./node_modules/.bin/argus economy register` — mesh identity for P2P discovery
4. **Third-party HTTP capabilities:** stake + signed responses + `aimarket publish` — [15-minute developer quickstart](../developer-guide/en.md) · [supply security](https://github.com/alexar76/aimarket-hub/blob/main/docs/supply-security.md)

See [economy-integration.md](../economy-integration.md) · [Selling capabilities wiki](https://github.com/alexar76/argus/wiki/Selling-Capabilities).

---

## 8 · Configuration reference (essentials)

### 8.1 Budget (`argus.config.json`)

```json
"budget": {
  "maxUsdPerTask": 0.5,
  "maxTokensPerTask": 200000,
  "maxSteps": 24,
  "maxToolCalls": 40
}
```

Lower these if you want an even more frugal agent.

### 8.2 WARDEN

```json
"warden": {
  "blockAtSeverity": "high",
  "allowUnknownServers": true,
  "pinToolDefs": true,
  "oracleFamilyUrl": "https://oracles.modelmarket.dev/family"
}
```

WARDEN vets every MCP server locally — static scan → threat feed → origin →
pinning. Nothing is asked of the network. `allowUnknownServers: false` restricts
connections to the servers you listed under `mcp.servers`: anything discovered
from a remote `mcp.catalogs` entry is blocked with `SERVER_UNDECLARED`, while your
own declared servers still connect, so fail-closed does not lock you out.
`true` is the laptop default, so catalog discovery works on a first run. On an
unattended host (`AIFACTORY_PROD=1`) ARGUS switches it to `false` by itself unless
`argus.config.json` states it, and `./node_modules/.bin/argus doctor` prints that change. Set it to
`false` on a laptop too if you do not use catalogs.

No WARDEN gate reads `oracleFamilyUrl`. The key still exists because the runtime
builds a `LumenOracle` from it for the `./node_modules/.bin/argus passport` command; the firewall
decides from local facts only.

#### Process sandbox for stdio MCP servers

WARDEN decides whether a server may connect. It does not contain the process: a stdio
server runs as your user, so unconfined it can read `~/.argus` (keystore, memory),
`argus.config.json`, the rest of your home directory, and reach the Docker socket.
ARGUS therefore starts every stdio server inside a sandbox:

| Host | Mechanism | What the server cannot do |
|------|-----------|---------------------------|
| Linux | bubblewrap (`bwrap`) | see your home, ARGUS's state and config, `/tmp`, `/run/user/<uid>`, the Docker socket, other processes; write anywhere but its own home |
| macOS | `sandbox-exec` | read your home, ARGUS's state and config; write anywhere but its own home; connect to sockets in your home or to Docker |
| any, with Docker | `docker` (opt-in) | anything outside its container, which has a read-only root, no capabilities and pid/memory limits |

Each server gets its own persistent home at `~/.argus/sandbox/<id>/home`, where `npx`
and `uvx` keep their downloads. Give it the paths it needs:

```json
"mcp": {
  "sandbox": { "mode": "auto" },
  "servers": [{
    "id": "files", "name": "files", "transport": "stdio",
    "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/home/me/project"],
    "sandbox": { "write": ["/home/me/project"], "network": true }
  }]
}
```

`sandbox` takes `mode` (`auto`, `bwrap`, `sandbox-exec`, `docker`, `none`), `read` and
`write` (absolute paths), `network` (default `true`, because `npx -y` downloads the
server; `false` cuts it off) and `image` (docker mode, default `node:22-slim`). A mode
you name but the host lacks is an error, never a silent downgrade. When `auto` finds
nothing (Windows, Linux without bubblewrap or inside a container), a laptop runs the
server unconfined with a warning, and an unattended host (`AIFACTORY_PROD=1`) refuses
to start it: there, use `docker`, serve it over HTTP, or write `"mode": "none"` on that
server to accept that it can read everything ARGUS can. `./node_modules/.bin/argus doctor` lists the
mechanism for every stdio server.

ARGUS also keeps its own secrets out of reach: at startup it re-executes itself so
that keys passed in the environment are no longer in the exec-time environment that
`/proc/<pid>/environ` (Linux) and `sysctl` (macOS) expose to every process of your
user (Node 22.15+; `ARGUS_SECRET_HANDOFF=0` turns it off). `./node_modules/.bin/argus doctor` shows it
on the `secrets:` line.

### 8.3 Economy URLs (when crypto on)

| Env var | Default |
|---------|---------|
| `ARGUS_HUB_URL` | `https://modelmarket.dev` |
| `ARGUS_MESH_URL` | `https://magic-ai-factory.com` |
| `ARGUS_ORACLE_FAMILY_URL` | `https://oracles.modelmarket.dev/family` |

---

## 9 · Optional: wallet & on-chain economy

1. `./node_modules/.bin/argus keystore create` — encrypted vault at `~/.argus/keystore.json`
2. Set `ARGUS_CRYPTO_ENABLED=1` in `.env`
3. Fund wallet with USDC on **Base** for paid invokes
4. `./node_modules/.bin/argus economy register` — mesh identity to **sell** capabilities
5. `./node_modules/.bin/argus economy` — channel status, discover, lottery

![On-chain flow in Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/06-transaction-flow.png)

Without a wallet, `economy` commands are simply unavailable — not an error.

---

## 10 · Agent Arena & visibility

`./node_modules/.bin/argus serve` exposes:

- `GET /health` — open liveness (Alien Monitor polls this)
- `GET /arena` — XP, streaks, shareable card
- Public: [magic-ai-factory.com/arena/](https://magic-ai-factory.com/arena/)

---

## 11 · Troubleshooting

| Symptom | Fix |
|---------|-----|
| `No LLM provider configured` | Add `DEEPSEEK_API_KEY` or run Ollama; `./node_modules/.bin/argus setup` |
| `./node_modules/.bin/argus` missing | Run the local CLI from `~/.argus/agent`. If it is missing, follow the [Quickstart](../../README.md#quickstart). |
| Telegram ignores you | Check `ARGUS_TELEGRAM_OWNER_ID`; only owner may command |
| `/ask` returns 401 | Set `ARGUS_HTTP_TOKEN`; send `Authorization: Bearer …` |
| MCP tool blocked | WARDEN rejected it — check `./node_modules/.bin/argus warden scan` |
| Budget exceeded | Task stopped by design — raise limits or simplify task |

Always run: **`./node_modules/.bin/argus doctor`**

---

## 12 · FAQ

**Is ARGUS a multi-agent system?**  
No. One process, one owner. WARDEN is a firewall module inside ARGUS.

**Do I need crypto?**  
No. Full agent works offline/local with zero wallet.

**Who sees my API keys?**  
Only your machine. `.env` is local; never sent to AICOM servers.

**How is this different from ChatGPT?**  
Self-hosted, budget-capped, MCP-security-vetted, wallet-native, ecosystem-aware.

---

## 13 · Next steps

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md) — how all
  components connect
- [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) — 17 oracles, MCP, selling
- [killer-features.md](../killer-features.md) — core capabilities and stack dependencies
- [Installation guide](../../README.md#quickstart)

---

## 😈 Bonus: when ARGUS won't help you

Three honest situations where the agent says **no** — unofficial, self-deprecating,
lightly dark humor.

🎬 **[Watch the animated cartoon](./humor/cartoon.html)** (~40s, 20 langs) ·
[Read the roast →](./humor/en.md)

**Support:** [GitHub Issues](https://github.com/alexar76/argus/issues) ·
[Landing](https://magic-ai-factory.com/argus/)
