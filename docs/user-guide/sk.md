# ARGUS-3 — Používateľská príručka (Slovenčina)

> inštalácia · nastavenie · denné používanie

---

## Čo je ARGUS

ARGUS-3 je váš osobný AI agent — jediná súčasť AICOM na priamu konverzáciu s človekom. Beží na vašom počítači s vašimi API kľúčmi. WARDEN kontroluje každý MCP nástroj pred spustením. Zvyšok ekosystému (Factory, Hub, Oracles) je autonómny; vy komunikujete s ARGUS.

## Inštalácia

Podľa časti [Inštalácia](../../README.md#quickstart) nainštalujte ARGUS lokálne pomocou npm a overte podpisy. Príkazy nižšie spúšťajte z `~/.argus/agent`. Sprievodca: krypto peňaženka (voliteľné, predvolene VYP), režim prostredia, LLM poskytovateľ, Telegram, HTTP token.

## Denné používanie

`./node_modules/.bin/argus doctor` — kontrola. `./node_modules/.bin/argus ask "úloha"` — jednorazovo. `./node_modules/.bin/argus chat` — interaktívny REPL. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. Kľúče v `~/.argus/agent/.env`; konfig v `argus.config.json`.

## Ako komunikovať s ARGUS

Píšte jasné úlohy s cieľom, nie vágne vibes. ARGUS odpovedá vo vašom jazyku. Každá úloha má tvrdý rozpočet (tokeny + USD) — dokončí a zastaví sa. Citlivé nástroje vyžadujú explicitné schválenie v CLI/Telegram.

## Riešenie problémov

Najprv `./node_modules/.bin/argus doctor`. Žiadny LLM? Pridajte `DEEPSEEK_API_KEY` alebo spustite Ollama. MCP blokované? `./node_modules/.bin/argus warden scan`. Rozpočet vyčerpaný? Zúžte úlohu alebo zvýšte limity.

---

## 😈 Keď ARGUS nepomôže

Tri úprimné dôvody, prečo agent povie nie.

🎬 [Pozrieť animovaný cartoon →](./humor/cartoon.html?lang=sk) · **[Prečítajte celý roast →](./humor/sk.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
