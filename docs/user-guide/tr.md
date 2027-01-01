# ARGUS-3 — Kullanıcı Kılavuzu (Türkçe)

> kurulum · yapılandırma · günlük kullanım

---

## ARGUS nedir

ARGUS-3 kişisel AI ajantınızdır — doğrudan insan konuşması için tek AICOM bileşeni. Makinenizde, API anahtarlarınızla çalışır. WARDEN her MCP aracını çalıştırmadan önce inceler. Ekosistemin geri kalanı (Factory, Hub, Oracles) özerk; siz ARGUS ile konuşursunuz.

## Kurulum

ARGUS’u npm ile yerel olarak kurmak ve imzaları doğrulamak için [Kurulum](../../README.md#quickstart) bölümünü izleyin. Aşağıdaki komutları `~/.argus/agent` dizininden çalıştırın. Sihirbaz: crypto cüzdan (isteğe bağlı, varsayılan KAPALI), ortam modu, LLM sağlayıcı, Telegram, HTTP token.

## Günlük kullanım

`./node_modules/.bin/argus doctor` — sağlık kontrolü. `./node_modules/.bin/argus ask "görev"` — tek seferlik. `./node_modules/.bin/argus chat` — etkileşimli REPL. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. Anahtarlar `~/.argus/agent/.env`; yapılandırma `argus.config.json`.

## ARGUS ile nasıl konuşulur

Bitiş çizgisi net görevler yazın, belirsiz vibe'lar değil. ARGUS kullandığınız dilde cevap verir. Her görevin sabit bütçesi (token + USD) vardır — bitirir ve durur. Hassas araçlar CLI/Telegram'da açık onay gerektirir.

## Sorun giderme

Önce `./node_modules/.bin/argus doctor` çalıştırın. LLM yok mu? `DEEPSEEK_API_KEY` ekleyin veya Ollama başlatın. MCP engellendi mi? `./node_modules/.bin/argus warden scan`. Bütçe aşıldı mı? Görevi daraltın veya limitleri artırın.

---

## 😈 ARGUS'un yardım etmeyeceği durumlar

Ajanın hayır demesinin üç dürüst nedeni.

🎬 [Animasyonu izle →](./humor/cartoon.html?lang=tr) · **[Tam roast'u oku →](./humor/tr.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
