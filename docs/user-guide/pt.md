# ARGUS-3 — Guia do usuário (Português)

> instalação · configuração · uso diário

---

## O que é ARGUS

ARGUS-3 é seu agente de IA pessoal — o único componente AICOM feito para conversa direta com humanos. Roda na sua máquina com suas chaves API. WARDEN verifica cada ferramenta MCP antes de executar. O resto do ecossistema (Factory, Hub, Oracles) opera de forma autônoma; você fala com o ARGUS.

## Instalação

Siga [Instalação](../../README.md#quickstart) para instalar localmente com npm e verificar as assinaturas. Execute os comandos abaixo em `~/.argus/agent`. O assistente cobre: carteira cripto (opcional, OFF por padrão), modo de ambiente, provedor LLM, Telegram opcional, token HTTP opcional.

## Uso diário

`./node_modules/.bin/argus doctor` — verificação de saúde. `./node_modules/.bin/argus ask "tarefa"` — execução única. `./node_modules/.bin/argus chat` — REPL interativo. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. Chaves em `~/.argus/agent/.env`; config em `argus.config.json`.

## Como falar com ARGUS

Escreva tarefas claras com fim definido, não vibes vagas. ARGUS responde no idioma que você usar. Cada tarefa tem orçamento fixo (tokens + USD) — termina e para. Ferramentas sensíveis exigem aprovação explícita no CLI/Telegram.

## Solução de problemas

Execute `./node_modules/.bin/argus doctor` primeiro. Sem LLM? Adicione `DEEPSEEK_API_KEY` ou inicie Ollama. MCP bloqueado? Verifique `./node_modules/.bin/argus warden scan`. Orçamento excedido? Reduza a tarefa ou aumente limites na config.

---

## 😈 Quando o ARGUS não vai ajudar

Três razões honestas para o agente dizer não.

🎬 [Assistir ao cartoon animado →](./humor/cartoon.html?lang=pt) · **[Ler o roast completo →](./humor/pt.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
