# ARGUS-3 — Hướng dẫn người dùng (Tiếng Việt)

> cài đặt · thiết lập · sử dụng hàng ngày

---

## ARGUS là gì

ARGUS-3 là agent AI cá nhân — thành phần AICOM duy nhất cho hội thoại trực tiếp với con người. Chạy trên máy bạn với API key của bạn. WARDEN kiểm tra mọi công cụ MCP trước khi chạy. Phần còn lại (Factory, Hub, Oracles) tự vận hành; bạn nói chuyện với ARGUS.

## Cài đặt

Làm theo [Cài đặt](../../README.md#quickstart) để cài đặt cục bộ bằng npm và xác minh chữ ký. Chạy các lệnh dưới đây từ `~/.argus/agent`. Trình hướng dẫn: ví crypto (tùy chọn, mặc định TẮT), chế độ môi trường, nhà cung cấp LLM, Telegram, token HTTP.

## Sử dụng hàng ngày

`./node_modules/.bin/argus doctor` — kiểm tra sức khỏe. `./node_modules/.bin/argus ask "nhiệm vụ"` — một lần. `./node_modules/.bin/argus chat` — REPL tương tác. `./node_modules/.bin/argus serve` — HTTP + Telegram + Arena. Key trong `~/.argus/agent/.env`; config trong `argus.config.json`.

## Cách nói chuyện với ARGUS

Viết nhiệm vụ rõ ràng có đích đến, không phải vibe mơ hồ. ARGUS trả lời bằng ngôn ngữ bạn dùng. Mỗi nhiệm vụ có ngân sách cứng (token + USD) — xong rồi dừng. Công cụ nhạy cảm cần phê duyệt rõ trên CLI/Telegram.

## Khắc phục sự cố

Chạy `./node_modules/.bin/argus doctor` trước. Không có LLM? Thêm `DEEPSEEK_API_KEY` hoặc chạy Ollama. MCP bị chặn? Kiểm tra `./node_modules/.bin/argus warden scan`. Vượt ngân sách? Thu hẹp nhiệm vụ hoặc tăng giới hạn.

---

## 😈 Khi ARGUS sẽ không giúp bạn

Ba lý do trung thực agent từ chối.

🎬 [Xem hoạt hình →](./humor/cartoon.html?lang=vi) · **[Đọc roast đầy đủ →](./humor/vi.md)**

---

- [Ecosystem whitepaper (EN)](https://github.com/alexar76/aicom/blob/main/docs/ecosystem/whitepaper/en.md)
- [GitHub Issues](https://github.com/alexar76/argus/issues)
- [Landing](https://magic-ai-factory.com/argus/)
