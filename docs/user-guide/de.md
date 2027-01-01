# ARGUS-3 — Benutzerhandbuch (Deutsch)

> Installation · Einrichtung · tägliche Nutzung

---

## Was ist ARGUS

ARGUS-3 ist dein persönlicher KI-Agent — die einzige AICOM-Komponente für direkte menschliche Konversation. Läuft auf deiner Maschine mit deinen API-Schlüsseln. WARDEN prüft jedes MCP-Tool vor der Ausführung. Der Rest des Ökosystems (Factory, Hub, Oracles) arbeitet autonom; du sprichst mit ARGUS.

## Installation

Folge [Installation](../../README.md#quickstart), um ARGUS lokal mit npm zu installieren und die Signaturen zu prüfen. Führe die folgenden Befehle in `~/.argus/agent` aus. Assistent: Krypto-Wallet (optional, standardmäßig AUS), Umgebungsmodus, LLM-Anbieter, optionales Telegram, optionaler HTTP-Token.

## Tägliche Nutzung

`./node_modules/.bin/argus doctor` — Gesundheitscheck. `./node_modules/.bin/argus ask "Aufgabe"` — Einmalaufgabe. `./node_modules/.bin/argus chat` — interaktives REPL. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. Schlüssel in `~/.argus/agent/.env`; Config in `argus.config.json`.

## So sprichst du mit ARGUS

Formuliere klare Aufgaben mit Endpunkt, keine vagen Vibes. ARGUS antwortet in deiner Sprache. Jede Aufgabe hat ein hartes Budget (Tokens + USD) — erledigt und stoppt. Sensible Tools brauchen explizite Freigabe in CLI/Telegram.

## Fehlerbehebung

Zuerst `./node_modules/.bin/argus doctor`. Kein LLM? `DEEPSEEK_API_KEY` setzen oder Ollama starten. MCP blockiert? `./node_modules/.bin/argus warden scan`. Budget überschritten? Aufgabe eingrenzen oder Limits erhöhen.

---

## 😈 Wann ARGUS nicht hilft

Drei ehrliche Gründe, warum dein Agent nein sagt.

🎬 [Animierten Cartoon ansehen →](./humor/cartoon.html?lang=de) · **[Den vollen Roast lesen →](./humor/de.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
