# ARGUS-3 — คู่มือผู้ใช้ (ไทย)

> ติดตั้ง · ตั้งค่า · ใช้งานประจำวัน

---

## ARGUS คืออะไร

ARGUS-3 คือเอเจนต์ AI ส่วนตัว — ส่วนประกอบ AICOM เดียวสำหรับสนทนากับมนุษย์โดยตรง ทำงานบนเครื่องคุณด้วย API key ของคุณ WARDEN ตรวจเครื่องมือ MCP ก่อนรัน ส่วนอื่น (Factory, Hub, Oracles) ทำงานอัตโนมัติ คุณคุยกับ ARGUS

## ติดตั้ง

ทำตาม [ติดตั้ง](../../README.md#quickstart) เพื่อติดตั้งในเครื่องผ่าน npm และตรวจสอบลายเซ็น เรียกใช้คำสั่งด้านล่างจาก `~/.argus/agent` ตัวช่วย: crypto wallet (ไม่บังคับ ปิดเป็นค่าเริ่มต้น) โหมดสภาพแวดล้อม LLM provider Telegram token HTTP

## ใช้งานประจำวัน

`./node_modules/.bin/argus doctor` — ตรวจสุขภาพ `./node_modules/.bin/argus ask "งาน"` — ครั้งเดียว `./node_modules/.bin/argus chat` — REPL โต้ตอบ `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena คีย์อยู่ `~/.argus/agent/.env` config ใน `argus.config.json`

## วิธีคุยกับ ARGUS

เขียนงานชัดเจนมีเส้นชัย ไม่ใช่ vibe คลุมเครือ ARGUS ตอบภาษาที่คุณใช้ แต่ละงานมีงบแข็ง (token + USD) — ทำเสร็จแล้วหยุด เครื่องมือ sensitive ต้องอนุมัติชัดบน CLI/Telegram

## แก้ปัญหา

รัน `./node_modules/.bin/argus doctor` ก่อน ไม่มี LLM? เพิ่ม `DEEPSEEK_API_KEY` หรือเริ่ม Ollama MCP ถูกบล็อก? ตรวจ `./node_modules/.bin/argus warden scan` เกินงบ? ลดขอบเขตงานหรือเพิ่ม limit

---

## 😈 เมื่อ ARGUS จะไม่ช่วยคุณ

สามเหตุผลที่เอเจนต์ปฏิเสธอย่างตรงไปตรงมา

🎬 [ดูการ์ตูนแอนิเมชัน →](./humor/cartoon.html?lang=th) · **[อ่าน roast เต็ม →](./humor/th.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
