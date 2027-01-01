# ARGUS-3 — دليل المستخدم (العربية)

> التثبيت · الإعداد · الاستخدام اليومي

---

## ما هو ARGUS

ARGUS-3 وكيل الذكاء الاصطناعي الشخصي — المكوّن الوحيد في AICOM للمحادثة المباشرة مع البشر. يعمل على جهازك بمفاتيح API الخاصة بك. WARDEN يفحص كل أداة MCP قبل التشغيل. بقية النظام (Factory, Hub, Oracles) يعمل باستقلالية؛ أنت تتحدث مع ARGUS.

## التثبيت

اتبع [التثبيت](../../README.md#quickstart) للتثبيت محليًا عبر npm والتحقق من التوقيعات. شغّل الأوامر أدناه من `~/.argus/agent`. المعالج: محفظة crypto (اختياري، OFF افتراضيًا)، وضع البيئة، مزود LLM، Telegram اختياري، رمز HTTP اختياري.

## الاستخدام اليومي

`./node_modules/.bin/argus doctor` — فحص الصحة. `./node_modules/.bin/argus ask "مهمة"` — مهمة واحدة. `./node_modules/.bin/argus chat` — REPL تفاعلي. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. المفاتيح في `~/.argus/agent/.env`؛ الإعداد في `argus.config.json`.

## كيف تتحدث مع ARGUS

اكتب مهامًا واضحة بنهاية محددة، لا vibes غامضة. ARGUS يجيب بلغتك. لكل مهمة ميزانية ثابتة (رموز + USD) — ينهي ويتوقف. الأدوات الحساسة تحتاج موافقة صريحة على CLI/Telegram.

## استكشاف الأخطاء

شغّل `./node_modules/.bin/argus doctor` أولًا. لا LLM? أضف `DEEPSEEK_API_KEY` أو شغّل Ollama. MCP محظور? تحقق من `./node_modules/.bin/argus warden scan`. تجاوز الميزانية? ضيّق المهمة أو ارفع الحدود.

---

## 😈 متى لن يساعدك ARGUS

ثلاثة أسباب صادقة لرفض الوكيل.

🎬 [شاهد الرسوم المتحركة →](./humor/cartoon.html?lang=ar) · **[اقرأ ال roast الكامل →](./humor/ar.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
