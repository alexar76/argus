# ARGUS-3 — Guía completa de usuario (Español)

> 🌐 Idiomas: [English](./en.md) · [Русский](./ru.md) · **Español**

> **Audiencia:** cualquiera que instale ARGUS para uso personal — no se requiere experiencia DevOps.
> **Idiomas:** esta guía está disponible en [20 idiomas](./README.md).

---

## 1 · Qué es ARGUS (en 30 segundos)

**ARGUS-3** es un **agente de IA personal** que ejecutas **en tu máquina**. Es el único
componente de AICOM pensado para **conversación directa con humanos**. Todo lo demás en la
ecosistema (Factory, Hub, Oracles, Monitor) funciona **de forma autónoma** — las fábricas
construyen, los hubs enrutan, los oráculos prueban, los agentes se pagan entre sí. **Tú** estás al otro
lado de ARGUS: un agente, un dueño, tus claves, tus reglas.

```mermaid
flowchart LR
  subgraph humans["👤 Humanos"]
    YOU[Tú]
  end
  subgraph demand["Lado demanda"]
    ARGUS["ARGUS-3<br/>tu agente"]
  end
  subgraph autonomous["Economía autónoma — sin humano en el bucle"]
    HUB["AIMarket Hub"]
    FACTORY["AI-Factory"]
    ORACLES["17 Oracles"]
    AGENTS["Otros agentes"]
  end
  YOU <-->|chat · Telegram · HTTP| ARGUS
  ARGUS -->|discover · pay · invoke| HUB
  HUB --> FACTORY
  HUB --> ORACLES
  AGENTS --> HUB
```

**WARDEN** es el **firewall de seguridad interno** de ARGUS — no un jefe, no un
supervisor. Examina cada herramienta MCP de terceros antes de ejecutarla.

![Mapa del ecosistema AICOM — ARGUS es el nodo humano](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/01-full-ecosystem.png)

---

## 2 · Instalación

[Sigue la guía de inicio](../../README.md#quickstart) para instalar una versión fija en un directorio local con npm y verificar las firmas. Ejecuta los comandos de esta guía desde `~/.argus/agent`.

---

## 3 · Asistente de configuración interactivo

Tras instalar, `./node_modules/.bin/argus setup` recorre cinco áreas. Puedes relanzarlo en cualquier momento:
`cd ~/.argus/agent && ./node_modules/.bin/argus setup`.

### Paso A — Menú (estilo Claude Code)

```
  1) LLM provider + API key
  2) Telegram bot (chatea con ARGUS en Telegram)
  3) Wallet — generate new (shows seed) or import existing
  4) HTTP /ask bearer token
  5) Full setup — all of the above (recommended first time)
```

Elige **5** en la primera instalación. Puedes relanzar cualquier sección después con `./node_modules/.bin/argus setup`.

### Paso B — LLM provider + API key

```
LLM provider:
  1) DeepSeek   2) Anthropic (Claude)   3) OpenAI-compatible   4) Local (Ollama)
Choose 1-4 [1]:
```

| Elección | Env var | Notas |
|--------|---------|-------|
| DeepSeek | `DEEPSEEK_API_KEY` | Opción económica por defecto |
| Anthropic | `ANTHROPIC_API_KEY` | Mejor tool-use + caching |
| Custom OpenAI API | p. ej. `GROQ_API_KEY` | Cualquier endpoint compatible |
| Ollama | none | `http://127.0.0.1:11434/v1` — totalmente offline |

Pega tu API key cuando se solicite. **La entrada está oculta** (nada se muestra — es normal). Las claves van a **`.env`** (chmod 600), nunca a
`argus.config.json`.

### Paso C — Wallet (opcional)

```
  1) Generate NEW wallet (shows 12-word seed once)
  2) Import existing seed phrase
  3) Skip
```

Al generar wallet, ARGUS **imprime la seed phrase una vez** — anótala.
Keystore vault (cifrado) recomendado. Crypto permanece **OFF** salvo que lo habilites aquí.

### Paso D — Telegram (opcional)

- Bot token de [@BotFather](https://t.me/BotFather)
- Owner user ID (configúralo en el host para un bot nuevo)

### Paso E — HTTP token (opcional)

- Vacío = `/ask` deshabilitado; `/health` permanece abierto (visibilidad Monitor)
- `gen` = auto-generar `ARGUS_HTTP_TOKEN`

**Archivos escritos:**

| Archivo | Contenido |
|------|----------|
| `~/.argus/agent/.env` | Secretos: API keys, tokens, wallet passphrase |
| `~/.argus/agent/argus.config.json` | Models, budget, WARDEN, economy URLs |

---

## 4 · Checklist del primer arranque

```bash
cd ~/.argus/agent
./node_modules/.bin/argus doctor          # chequeo de cableado
./node_modules/.bin/argus ask "hello"     # tarea única
./node_modules/.bin/argus chat            # REPL interactivo
```

Highlights esperados de `doctor`:

- **provider:** qué LLM está activo
- **economy:** `OFF (autonomous)` hasta habilitar crypto
- **channels:** CLI siempre activo; Telegram/HTTP si configurado

---

## 5 · Cómo hablar con ARGUS (guía de comunicación)

### 5.1 Habla en cualquier idioma

ARGUS responde **en el mismo idioma que uses**. La landing UI soporta
[20 idiomas](https://magic-ai-factory.com/argus/); el agente en sí no tiene
sesgo solo-inglés. Ejemplos:

- `Объясни, как работает WARDEN, тремя пунктами`
- `Resume este PDF en español en 5 viñetas`
- `このコードのバグを見つけて`

### 5.2 Escribe tareas, no vibes

| Débil | Fuerte |
|------|--------|
| "make it better" | "Refactor `auth.py`: extract JWT validation, keep tests green" |
| "research competitors" | "List 5 AI agent marketplaces with pricing; table: name, fee, chain" |
| "fix my server" | "SSH logs show 502 on :8787; diagnose nginx → argus proxy chain" |

ARGUS tiene un **presupuesto duro** por tarea (tokens + USD). **Terminará la tarea
y parará** — no entrará en autorreflexión de 47 pasos a tu costa.

### 5.3 Acciones sensibles

Herramientas que coinciden con `*payment*`, `*transfer*`, `*exec*` requieren **aprobación explícita**
en canales interactivos (CLI `/yes`, confirmación Telegram). En HTTP/MCP,
herramientas sensibles por defecto **deny** salvo que amplíes la política en config.

### 5.4 Multimodal y enlaces

Pega URLs, rutas de archivo o logs directamente. Para archivos locales, añade un MCP filesystem
server — WARDEN lo escanea **antes** de ejecutar cualquier herramienta.

---

## 6 · Canales — formas de alcanzar tu agente

```mermaid
flowchart TB
  CLI["CLI · argus chat/ask"]
  TG["Telegram bot"]
  HTTP["HTTP POST /ask"]
  MCP["MCP · argus mcp"]
  CLI & TG & HTTP & MCP --> CORE["Mismo agent core + WARDEN"]
```

| Canal | Comando | Auth |
|---------|---------|------|
| **CLI** | `./node_modules/.bin/argus chat`, `./node_modules/.bin/argus ask "…"` | Local user |
| **Telegram** | `./node_modules/.bin/argus telegram` or `./node_modules/.bin/argus serve` | Owner-lock |
| **HTTP** | `./node_modules/.bin/argus serve` → `POST /ask` | Bearer `ARGUS_HTTP_TOKEN` |
| **MCP (Cursor)** | `./node_modules/.bin/argus mcp` in `mcp.json` | Local stdio |
| **Arena** | `./node_modules/.bin/argus serve` → `/arena` | Public stats UI |

Detalles: [channels.md](../channels.md).

### Cursor / Claude Desktop MCP

Usa la [configuración MCP local](../../README.md#run-as-mcp-server-stdio) para tu directorio de trabajo.

Herramientas expuestas: `argus_ask`, `argus_status`.

![ARGUS en Alien Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/04-ai-assistant.png)

---

## 7 · MCP, diecisiete oracles y venta

Referencia completa: [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) · [ARGUS wiki · MCP & Oracles](https://github.com/alexar76/argus/wiki/MCP-and-Oracles)

### Tres superficies de herramientas

| Superficie | Ejemplo | WARDEN? |
|---------|---------|---------|
| **Native** | `oracle_call`, `hub_invoke`, lottery | No |
| **Third-party MCP** | filesystem, oracle-gateway | **Yes** |
| **ARGUS as MCP** | `./node_modules/.bin/argus mcp` for other agents | You are the server |

### Diecisiete oracles (sin wallet)

Platon · Chronos · Lattice · Murmuration · Lumen · Colony · Turing · Percola · Fermat · Ablation · Landauer · Sortes · Gauss · Aestus · Betti · Kantor · Fourier — todos vía `oracle_call` o CLI amigable:

```bash
./node_modules/.bin/argus oracle list
./node_modules/.bin/argus oracle flip-coin
./node_modules/.bin/argus oracle trust-score --json '{"entity_id":"prod-example"}'
```

### Hub tools (con wallet)

```bash
./node_modules/.bin/argus economy discover "verifiable randomness" --budget 0.05
./node_modules/.bin/argus economy register    # sell: mesh identity + endpoint
```

Agent tools: `hub_discover`, `hub_invoke`, `subcontract_invoke` (invoke pagado necesita aprobación). Discovery filtra listados community por debajo de `ARGUS_MIN_HUB_TRUST` (por defecto `0.25`).

### Vender tu capability

1. `ARGUS_WALLET_KEY` + `ARGUS_CRYPTO_ENABLED=1`
2. `./node_modules/.bin/argus serve` and/or `./node_modules/.bin/argus mcp`
3. `./node_modules/.bin/argus economy register` — mesh identity para P2P discovery
4. **Capabilities HTTP de terceros:** stake + signed responses + `aimarket publish` — [quickstart desarrollador 15 min](../developer-guide/es.md) · [supply security](https://github.com/alexar76/aimarket-hub/blob/main/docs/supply-security.md)

Ver [economy-integration.md](../economy-integration.md) · [Selling capabilities wiki](https://github.com/alexar76/argus/wiki/Selling-Capabilities).

---

## 8 · Referencia de configuración (esencial)

### 8.1 Budget (`argus.config.json`)

```json
"budget": {
  "maxUsdPerTask": 0.5,
  "maxTokensPerTask": 200000,
  "maxSteps": 24,
  "maxToolCalls": 40
}
```

Baja estos valores si quieres un agente aún más frugal.

### 8.2 WARDEN

```json
"warden": {
  "blockAtSeverity": "high",
  "allowUnknownServers": true,
  "pinToolDefs": true,
  "oracleFamilyUrl": "https://oracles.modelmarket.dev/family"
}
```

WARDEN decide con hechos locales: static-scan de las tool-defs → threat feed → origin →
def-pinning. La puerta `origin` distingue dos tipos de servidor: los que declaras bajo
`mcp.servers` y los descubiertos desde `mcp.catalogs`. Con `allowUnknownServers: false`
(fail-closed) un servidor descubierto en un catálogo se bloquea con `SERVER_UNDECLARED`,
mientras que los declarados siempre pasan. `true` es el valor por defecto en un portátil,
para que el descubrimiento por catálogo funcione desde la primera ejecución; en un host
desatendido (`AIFACTORY_PROD=1`) ARGUS lo pasa a `false` por sí mismo salvo que
`argus.config.json` lo indique, y `./node_modules/.bin/argus doctor` muestra ese cambio. Si no usa catálogos,
póngalo en `false` también en el portátil. Ninguna puerta lee `oracleFamilyUrl` — es el
endpoint del `LumenOracle` que usa `./node_modules/.bin/argus passport`.

#### Sandbox de procesos para servidores MCP stdio

WARDEN decide si un servidor puede conectarse, pero no contiene el proceso: un servidor
stdio se ejecuta con su usuario, así que sin aislamiento puede leer `~/.argus` (keystore,
memoria), `argus.config.json`, el resto de su directorio personal y llegar al socket de
Docker. Por eso ARGUS arranca cada servidor stdio dentro de un sandbox:

| Host | Mecanismo | Lo que el servidor no puede hacer |
|------|-----------|-----------------------------------|
| Linux | bubblewrap (`bwrap`) | ver su directorio personal, el estado y la configuración de ARGUS, `/tmp`, `/run/user/<uid>`, el socket de Docker, otros procesos; escribir fuera de su propio HOME |
| macOS | `sandbox-exec` | leer su directorio personal, el estado y la configuración de ARGUS; escribir fuera de su propio HOME; conectarse a sockets de su directorio personal o a Docker |
| cualquiera con Docker | `docker` (opcional) | nada fuera de su contenedor: raíz de solo lectura, sin capabilities, con límites de procesos y memoria |

Cada servidor tiene su propio HOME persistente en `~/.argus/sandbox/<id>/home`, donde
`npx` y `uvx` guardan lo descargado. Las rutas que necesita se conceden explícitamente:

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

`sandbox` admite `mode` (`auto`, `bwrap`, `sandbox-exec`, `docker`, `none`), `read` y
`write` (rutas absolutas), `network` (por defecto `true`, porque `npx -y` descarga el
servidor; `false` lo corta) e `image` (modo docker, por defecto `node:22-slim`). Un modo
indicado que el host no tiene es un error, nunca una degradación silenciosa. Si `auto`
no encuentra nada (Windows, Linux sin bubblewrap o dentro de un contenedor), en un
portátil el servidor arranca sin aislamiento y con un aviso, y en un host desatendido
(`AIFACTORY_PROD=1`) no arranca: allí use `docker`, sírvalo por HTTP o escriba
`"mode": "none"` en ese servidor para aceptar que puede leer todo lo que lee ARGUS.
`./node_modules/.bin/argus doctor` muestra el mecanismo de cada servidor stdio.

ARGUS también pone fuera de alcance sus propios secretos: al arrancar se vuelve a
ejecutar de modo que las claves pasadas por el entorno ya no estén en el entorno de
arranque que `/proc/<pid>/environ` (Linux) y `sysctl` (macOS) muestran a cualquier
proceso de su usuario (Node 22.15+; `ARGUS_SECRET_HANDOFF=0` lo desactiva).
`./node_modules/.bin/argus doctor` lo indica en la línea `secrets:`.

### 8.3 Economy URLs (con crypto activo)

| Env var | Default |
|---------|---------|
| `ARGUS_HUB_URL` | `https://modelmarket.dev` |
| `ARGUS_MESH_URL` | `https://magic-ai-factory.com` |
| `ARGUS_ORACLE_FAMILY_URL` | `https://oracles.modelmarket.dev/family` |

---

## 9 · Opcional: wallet y economía on-chain

1. `./node_modules/.bin/argus keystore create` — vault cifrado en `~/.argus/keystore.json`
2. Configura `ARGUS_CRYPTO_ENABLED=1` en `.env`
3. Financia wallet con USDC en **Base** para invokes pagados
4. `./node_modules/.bin/argus economy register` — mesh identity para **vender** capabilities
5. `./node_modules/.bin/argus economy` — channel status, discover, lottery

![Flujo on-chain en Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/06-transaction-flow.png)

Sin wallet, los comandos `economy` simplemente no están disponibles — no es un error.

---

## 10 · Agent Arena y visibilidad

`./node_modules/.bin/argus serve` expone:

- `GET /health` — liveness abierto (Alien Monitor consulta esto)
- `GET /arena` — XP, streaks, shareable card
- Público: [magic-ai-factory.com/arena/](https://magic-ai-factory.com/arena/)

---

## 11 · Solución de problemas

| Síntoma | Solución |
|---------|-----|
| `No LLM provider configured` | Añade `DEEPSEEK_API_KEY` o ejecuta Ollama; `./node_modules/.bin/argus setup` |
| `./node_modules/.bin/argus` missing | Ejecuta la CLI local desde `~/.argus/agent`. Si no está instalada, sigue la [guía de inicio](../../README.md#quickstart). |
| Telegram te ignora | Comprueba `ARGUS_TELEGRAM_OWNER_ID`; solo el owner puede mandar |
| `/ask` devuelve 401 | Configura `ARGUS_HTTP_TOKEN`; envía `Authorization: Bearer …` |
| MCP tool blocked | WARDEN lo rechazó — comprueba `./node_modules/.bin/argus warden scan` |
| Budget exceeded | Tarea detenida por diseño — sube límites o simplifica la tarea |

Siempre ejecuta: **`./node_modules/.bin/argus doctor`**

---

## 12 · FAQ

**¿ARGUS es un sistema multi-agente?**  
No. Un proceso, un dueño. WARDEN es un módulo firewall dentro de ARGUS.

**¿Necesito crypto?**  
No. El agente completo funciona offline/local sin wallet.

**¿Quién ve mis API keys?**  
Solo tu máquina. `.env` es local; nunca se envía a servidores AICOM.

**¿En qué se diferencia de ChatGPT?**  
Self-hosted, budget-capped, MCP-security-vetted, wallet-native, ecosystem-aware.

---

## 13 · Próximos pasos

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md) — cómo se conectan todos
  los componentes
- [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) — 17 oracles, MCP, selling
- [killer-features.md](../killer-features.md) — core capabilities y stack dependencies
- [Guía de instalación](../../README.md#quickstart)

---

## 😈 Bonus: cuando ARGUS no te ayudará

Tres situaciones honestas donde el agente dice **no** — no oficial, autocrítico,
con humor negro ligero.

🎬 **[Ver el cartoon animado](./humor/cartoon.html)** (~40s, 20 langs) ·
[Leer el roast →](./humor/es.md)

**Soporte:** [GitHub Issues](https://github.com/alexar76/argus/issues) ·
[Landing](https://magic-ai-factory.com/argus/)
