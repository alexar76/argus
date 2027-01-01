# ARGUS-3 — Полное руководство пользователя (Русский)

> 🌐 Язык: [English](./en.md) · **Русский** · [Español](./es.md)

> **Аудитория:** все, кто устанавливает ARGUS для личного использования — DevOps-опыт не требуется.
> **Языки:** это руководство доступно на [20 языках](./README.md).

---

## 1 · Что такое ARGUS (за 30 секунд)

**ARGUS-3** — **персональный AI-агент**, который вы запускаете **на своей машине**. Это единственный
компонент AICOM, предназначенный для **прямого общения с человеком**. Всё остальное в
экосистеме (Factory, Hub, Oracles, Monitor) работает **автономно** — фабрики
строят, хабы маршрутизируют, оракулы доказывают, агенты платят друг другу. **Вы** находитесь на дальней
стороне ARGUS: один агент, один владелец, ваши ключи, ваши правила.

```mermaid
flowchart LR
  subgraph humans["👤 Люди"]
    YOU[Вы]
  end
  subgraph demand["Сторона спроса"]
    ARGUS["ARGUS-3<br/>ваш агент"]
  end
  subgraph autonomous["Автономная экономика — без человека в цикле"]
    HUB["AIMarket Hub"]
    FACTORY["AI-Factory"]
    ORACLES["17 Oracles"]
    AGENTS["Другие агенты"]
  end
  YOU <-->|чат · Telegram · HTTP| ARGUS
  ARGUS -->|discover · pay · invoke| HUB
  HUB --> FACTORY
  HUB --> ORACLES
  AGENTS --> HUB
```

**WARDEN** — **внутний брандмауэр безопасности** ARGUS — не начальник и не
надзиратель. Он проверяет каждый сторонний MCP-инструмент перед запуском.

![Карта экосистемы AICOM — ARGUS — узел для человека](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/01-full-ecosystem.png)

---

## 2 · Установка

[Следуйте инструкции](../../README.md#quickstart), чтобы установить фиксированную версию локально через npm и проверить подписи. Выполняйте команды этого руководства из каталога `~/.argus/agent`.

---

## 3 · Интерактивный мастер настройки

После установки `./node_modules/.bin/argus setup` проходит пять областей. Можно перезапустить в любой момент:
`cd ~/.argus/agent && ./node_modules/.bin/argus setup`.

### Шаг A — Меню (в стиле Claude Code)

```
  1) LLM provider + API key
  2) Telegram bot (чат с ARGUS в Telegram)
  3) Wallet — generate new (shows seed) or import existing
  4) HTTP /ask bearer token
  5) Full setup — all of the above (recommended first time)
```

При первой установке выберите **5**. Любой раздел можно перезапустить позже через `./node_modules/.bin/argus setup`.

### Шаг B — LLM provider + API key

```
LLM provider:
  1) DeepSeek   2) Anthropic (Claude)   3) OpenAI-compatible   4) Local (Ollama)
Choose 1-4 [1]:
```

| Выбор | Env var | Примечания |
|--------|---------|-------|
| DeepSeek | `DEEPSEEK_API_KEY` | Экономичный вариант по умолчанию |
| Anthropic | `ANTHROPIC_API_KEY` | Лучший tool-use + caching |
| Custom OpenAI API | напр. `GROQ_API_KEY` | Любой совместимый endpoint |
| Ollama | none | `http://127.0.0.1:11434/v1` — полностью offline |

Вставьте API key по запросу. **Ввод скрыт** (ничего не отображается — это нормально). Ключи попадают в **`.env`** (chmod 600), никогда в
`argus.config.json`.

### Шаг C — Wallet (опционально)

```
  1) Generate NEW wallet (shows 12-word seed once)
  2) Import existing seed phrase
  3) Skip
```

При генерации кошелька ARGUS **печатает seed phrase один раз** — запишите его.
Keystore vault (зашифрованный) рекомендуется. Crypto остаётся **ВЫКЛ**, если вы не включите его здесь.

### Шаг D — Telegram (опционально)

- Bot token от [@BotFather](https://t.me/BotFather)
- Owner user ID (для нового бота задайте на хосте)

### Шаг E — HTTP token (опционально)

- Пусто = `/ask` отключён; `/health` остаётся открытым (видимость для Monitor)
- `gen` = автогенерация `ARGUS_HTTP_TOKEN`

**Записываемые файлы:**

| Файл | Содержимое |
|------|----------|
| `~/.argus/agent/.env` | Секреты: API keys, tokens, wallet passphrase |
| `~/.argus/agent/argus.config.json` | Models, budget, WARDEN, economy URLs |

---

## 4 · Чеклист первого запуска

```bash
cd ~/.argus/agent
./node_modules/.bin/argus doctor          # проверка подключений
./node_modules/.bin/argus ask "hello"     # одноразовая задача
./node_modules/.bin/argus chat            # интерактивный REPL
```

Ожидаемые highlights вывода `doctor`:

- **provider:** какой LLM активен
- **economy:** `OFF (autonomous)` до включения crypto
- **channels:** CLI всегда включён; Telegram/HTTP при настройке

---

## 5 · Как общаться с ARGUS (руководство по коммуникации)

### 5.1 Говорите на любом языке

ARGUS отвечает **на том же языке, что и вы**. Landing UI поддерживает
[20 языков](https://magic-ai-factory.com/argus/); сам агент не
привязан к английскому. Примеры:

- `Объясни, как работает WARDEN, тремя пунктами`
- `Resume este PDF en español en 5 viñetas`
- `このコードのバグを見つけて`

### 5.2 Формулируйте задачи, а не «настроение»

| Слабо | Сильно |
|------|--------|
| "make it better" | "Refactor `auth.py`: extract JWT validation, keep tests green" |
| "research competitors" | "List 5 AI agent marketplaces with pricing; table: name, fee, chain" |
| "fix my server" | "SSH logs show 502 on :8787; diagnose nginx → argus proxy chain" |

У ARGUS **жёсткий бюджет** на задачу (tokens + USD). Он **завершит задачу
и остановится** — не уйдёт в 47-шаговую саморефлексию за ваш счёт.

### 5.3 Чувствительные действия

Инструменты, совпадающие с `*payment*`, `*transfer*`, `*exec*`, требуют **явного одобрения**
на интерактивных каналах (CLI `/yes`, подтверждение в Telegram). На HTTP/MCP
чувствительные инструменты по умолчанию **deny**, если вы не расширите политику в config.

### 5.4 Мультимодальность и ссылки

Вставляйте URL, пути к файлам или логи напрямую. Для локальных файлов добавьте MCP filesystem
server — WARDEN сканирует его **до** запуска любого инструмента.

---

## 6 · Каналы — способы связи с агентом

```mermaid
flowchart TB
  CLI["CLI · argus chat/ask"]
  TG["Telegram bot"]
  HTTP["HTTP POST /ask"]
  MCP["MCP · argus mcp"]
  CLI & TG & HTTP & MCP --> CORE["Тот же agent core + WARDEN"]
```

| Канал | Команда | Auth |
|---------|---------|------|
| **CLI** | `./node_modules/.bin/argus chat`, `./node_modules/.bin/argus ask "…"` | Local user |
| **Telegram** | `./node_modules/.bin/argus telegram` or `./node_modules/.bin/argus serve` | Owner-lock |
| **HTTP** | `./node_modules/.bin/argus serve` → `POST /ask` | Bearer `ARGUS_HTTP_TOKEN` |
| **MCP (Cursor)** | `./node_modules/.bin/argus mcp` in `mcp.json` | Local stdio |
| **Arena** | `./node_modules/.bin/argus serve` → `/arena` | Public stats UI |

Подробности: [channels.md](../channels.md).

### Cursor / Claude Desktop MCP

Используйте [локальную конфигурацию MCP](../../README.md#run-as-mcp-server-stdio) для своего рабочего каталога.

Экспонируемые инструменты: `argus_ask`, `argus_status`.

![ARGUS в Alien Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/04-ai-assistant.png)

---

## 7 · MCP, семнадцать oracles и продажа

Полный справочник: [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) · [ARGUS wiki · MCP & Oracles](https://github.com/alexar76/argus/wiki/MCP-and-Oracles)

### Три поверхности инструментов

| Поверхность | Пример | WARDEN? |
|---------|---------|---------|
| **Native** | `oracle_call`, `hub_invoke`, lottery | No |
| **Third-party MCP** | filesystem, oracle-gateway | **Yes** |
| **ARGUS as MCP** | `./node_modules/.bin/argus mcp` for other agents | You are the server |

### Семнадцать oracles (без кошелька)

Platon · Chronos · Lattice · Murmuration · Lumen · Colony · Turing · Percola · Fermat · Ablation · Landauer · Sortes · Gauss · Aestus · Betti · Kantor · Fourier — все через `oracle_call` или дружелюбный CLI:

```bash
./node_modules/.bin/argus oracle list
./node_modules/.bin/argus oracle flip-coin
./node_modules/.bin/argus oracle trust-score --json '{"entity_id":"prod-example"}'
```

### Hub tools (с кошельком)

```bash
./node_modules/.bin/argus economy discover "verifiable randomness" --budget 0.05
./node_modules/.bin/argus economy register    # sell: mesh identity + endpoint
```

Agent tools: `hub_discover`, `hub_invoke`, `subcontract_invoke` (платный invoke требует одобрения). Discovery фильтрует community listings ниже `ARGUS_MIN_HUB_TRUST` (по умолчанию `0.25`).

### Продажа вашей capability

1. `ARGUS_WALLET_KEY` + `ARGUS_CRYPTO_ENABLED=1`
2. `./node_modules/.bin/argus serve` and/or `./node_modules/.bin/argus mcp`
3. `./node_modules/.bin/argus economy register` — mesh identity для P2P discovery
4. **Сторонние HTTP capabilities:** stake + signed responses + `aimarket publish` — [15-минутный developer quickstart](../developer-guide/ru.md) · [supply security](https://github.com/alexar76/aimarket-hub/blob/main/docs/supply-security.md)

См. [economy-integration.md](../economy-integration.md) · [Selling capabilities wiki](https://github.com/alexar76/argus/wiki/Selling-Capabilities).

---

## 8 · Справочник конфигурации (основное)

### 8.1 Budget (`argus.config.json`)

```json
"budget": {
  "maxUsdPerTask": 0.5,
  "maxTokensPerTask": 200000,
  "maxSteps": 24,
  "maxToolCalls": 40
}
```

Уменьшите значения, если нужен ещё более экономный агент.

### 8.2 WARDEN

```json
"warden": {
  "blockAtSeverity": "high",
  "allowUnknownServers": true,
  "pinToolDefs": true,
  "oracleFamilyUrl": "https://oracles.modelmarket.dev/family"
}
```

WARDEN решает по локальным фактам: определения инструментов → лента угроз →
`origin` → закрепление определений. Шлюз `origin` различает два вида серверов:
объявленные оператором в `mcp.servers` и обнаруженные в удалённом каталоге из
`mcp.catalogs`. Только второй вид «неизвестен»: при
`allowUnknownServers: false` он блокируется с кодом `SERVER_UNDECLARED`, а
объявленный сервер подключается всегда, поэтому fail-closed остаётся
работоспособным. `true` — значение по умолчанию на ноутбуке, чтобы обнаружение через каталог
работало с первого запуска. На хосте без присмотра (`AIFACTORY_PROD=1`) ARGUS сам
переключает его в `false`, если `argus.config.json` его не задаёт, и `./node_modules/.bin/argus doctor`
показывает это изменение. Если каталоги не нужны, поставьте `false` и на ноутбуке. Ни один шлюз не читает `oracleFamilyUrl` — он нужен только
`LumenOracle` в runtime (команда `./node_modules/.bin/argus passport`).

#### Песочница для stdio MCP-серверов

WARDEN решает, можно ли подключать сервер, но сам процесс не ограничивает. stdio-сервер
работает от вашего пользователя, и без изоляции он может прочитать `~/.argus` (keystore,
память), `argus.config.json`, всю домашнюю папку и достучаться до сокета Docker.
Поэтому ARGUS запускает каждый stdio-сервер в песочнице:

| Хост | Механизм | Чего сервер не может |
|------|----------|----------------------|
| Linux | bubblewrap (`bwrap`) | видеть домашнюю папку, состояние и конфиг ARGUS, `/tmp`, `/run/user/<uid>`, сокет Docker, другие процессы; писать куда-либо, кроме своего HOME |
| macOS | `sandbox-exec` | читать домашнюю папку, состояние и конфиг ARGUS; писать куда-либо, кроме своего HOME; подключаться к сокетам в домашней папке и к Docker |
| любой, где есть Docker | `docker` (по выбору) | ничего за пределами своего контейнера: корень только для чтения, без capabilities, с лимитами на процессы и память |

У каждого сервера свой постоянный HOME в `~/.argus/sandbox/<id>/home`, там же `npx` и
`uvx` хранят скачанное. Нужные пути выдаются явно:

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

`sandbox` принимает `mode` (`auto`, `bwrap`, `sandbox-exec`, `docker`, `none`), `read` и
`write` (абсолютные пути), `network` (по умолчанию `true`: `npx -y` скачивает сервер;
`false` отключает сеть) и `image` (для режима docker, по умолчанию `node:22-slim`).
Если названного режима на хосте нет, это ошибка, а не тихое понижение. Если `auto`
ничего не нашёл (Windows, Linux без bubblewrap или внутри контейнера), на ноутбуке
сервер запускается без изоляции с предупреждением, а на хосте без присмотра
(`AIFACTORY_PROD=1`) не запускается вовсе. Там используйте `docker`, подключайте сервер
по HTTP или явно пропишите этому серверу `"mode": "none"`, если согласны, что он может
читать всё, что может ARGUS. `./node_modules/.bin/argus doctor` показывает механизм для каждого stdio-сервера.

Свои секреты ARGUS тоже убирает из досягаемости: при старте он перезапускает себя так,
что ключи, переданные через окружение, больше не лежат в стартовом окружении процесса.
Иначе любой процесс вашего пользователя прочитал бы их через `/proc/<pid>/environ`
(Linux) или `sysctl` (macOS). Нужен Node 22.15+, выключается `ARGUS_SECRET_HANDOFF=0`,
`./node_modules/.bin/argus doctor` показывает это в строке `secrets:`.

### 8.3 Economy URLs (при включённой crypto)

| Env var | Default |
|---------|---------|
| `ARGUS_HUB_URL` | `https://modelmarket.dev` |
| `ARGUS_MESH_URL` | `https://magic-ai-factory.com` |
| `ARGUS_ORACLE_FAMILY_URL` | `https://oracles.modelmarket.dev/family` |

---

## 9 · Опционально: кошелёк и on-chain economy

1. `./node_modules/.bin/argus keystore create` — зашифрованный vault в `~/.argus/keystore.json`
2. Установите `ARGUS_CRYPTO_ENABLED=1` в `.env`
3. Пополните wallet USDC в **Base** для платных invokes
4. `./node_modules/.bin/argus economy register` — mesh identity для **продажи** capabilities
5. `./node_modules/.bin/argus economy` — channel status, discover, lottery

![On-chain flow в Monitor](https://github.com/alexar76/alien-monitor/blob/main/docs/screenshots/06-transaction-flow.png)

Без кошелька команды `economy` просто недоступны — это не ошибка.

---

## 10 · Agent Arena и видимость

`./node_modules/.bin/argus serve` экспонирует:

- `GET /health` — открытый liveness (Alien Monitor опрашивает это)
- `GET /arena` — XP, streaks, shareable card
- Публично: [magic-ai-factory.com/arena/](https://magic-ai-factory.com/arena/)

---

## 11 · Устранение неполадок

| Симптом | Решение |
|---------|-----|
| `No LLM provider configured` | Добавьте `DEEPSEEK_API_KEY` или запустите Ollama; `./node_modules/.bin/argus setup` |
| `./node_modules/.bin/argus` missing | Запускайте локальный CLI из каталога `~/.argus/agent`. Если файл отсутствует, выполните [инструкцию по установке](../../README.md#quickstart). |
| Telegram вас игнорирует | Проверьте `ARGUS_TELEGRAM_OWNER_ID`; команды только от owner |
| `/ask` возвращает 401 | Установите `ARGUS_HTTP_TOKEN`; отправьте `Authorization: Bearer …` |
| MCP tool blocked | WARDEN отклонил — проверьте `./node_modules/.bin/argus warden scan` |
| Budget exceeded | Задача остановлена по дизайну — поднимите лимиты или упростите задачу |

Всегда запускайте: **`./node_modules/.bin/argus doctor`**

---

## 12 · FAQ

**ARGUS — это multi-agent система?**  
Нет. Один процесс, один владелец. WARDEN — модуль firewall внутри ARGUS.

**Нужна ли crypto?**  
Нет. Полный агент работает offline/local без кошелька.

**Кто видит мои API keys?**  
Только ваша машина. `.env` локален; никогда не отправляется на серверы AICOM.

**Чем это отличается от ChatGPT?**  
Self-hosted, budget-capped, MCP-security-vetted, wallet-native, ecosystem-aware.

---

## 13 · Следующие шаги

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md) — как все
  компоненты связаны
- [mcp-oracles-capabilities.md](../mcp-oracles-capabilities.md) — 17 oracles, MCP, selling
- [killer-features.md](../killer-features.md) — core capabilities и stack dependencies
- [Инструкция по установке](../../README.md#quickstart)

---

## 😈 Бонус: когда ARGUS вам не поможет

Три честные ситуации, где агент говорит **нет** — неофициально, с самоиронией
и лёгким чёрным юмором.

🎬 **[Смотреть анимированный мультфильм](./humor/cartoon.html)** (~40s, 20 langs) ·
[Читать roast →](./humor/ru.md)

**Поддержка:** [GitHub Issues](https://github.com/alexar76/argus/issues) ·
[Landing](https://magic-ai-factory.com/argus/)
