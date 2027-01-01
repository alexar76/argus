import { readFileSync } from "node:fs";
import { simpleParser } from "mailparser";
import { describe, expect, it } from "vitest";

// HTML-only messages still need a plain-text body for extraction. Keep the
// parser's legacy html-to-text dependency out of ARGUS's release tree.

// The options parsedSource (src/mail/transport.ts) passes for every inbound message.
const OPTIONS = { skipImageLinks: true, skipTextToHtml: true } as const;

function htmlMail(html: string): string {
  return [
    "From: Shop <shop@example.com>", "To: me@example.org", "Subject: Your code", "MIME-Version: 1.0",
    "Content-Type: text/html; charset=utf-8", "", html,
  ].join("\r\n");
}

async function textOf(html: string): Promise<string> {
  return (await simpleParser(htmlMail(html), OPTIONS)).text ?? "";
}

describe("HTML mail body", () => {
  it("locks mailparser to a release without the legacy HTML converter", () => {
    const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
      packages: Record<string, { dependencies?: Record<string, string> }>;
    };
    const dependencies = lock.packages["node_modules/mailparser"]?.dependencies;
    expect(dependencies).toBeDefined();
    expect(dependencies).not.toHaveProperty("html-to-text");
  });

  it("reads the code out of an HTML-only message", async () => {
    expect(await textOf("<html><body><p>Your code is <b>123456</b></p></body></html>")).toBe("Your code is 123456");
  });

  it("keeps table cells, list items and link targets apart, and drops scripts and styles", async () => {
    const text = await textOf(
      "<head><style>p{color:red}</style><script>alert(1)</script></head><body>"
      + "<table><tr><td>eSIM 5 GB</td><td>$4.50</td></tr></table>"
      + "<ul><li>one</li><li>two</li></ul>"
      + '<p>Confirm: <a href="https://example.com/verify?t=abc&amp;u=1">click here</a></p></body>',
    );
    expect(text).toContain("eSIM 5 GB");
    expect(text).toContain("$4.50");
    expect(text).toMatch(/\* one\n\s*\* two/);
    expect(text).toContain("click here [https://example.com/verify?t=abc&u=1]");
    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain("color:red");
  });

  it("decodes entities and keeps non-Latin text", async () => {
    expect(await textOf("<p>Ваш код: 987&#8209;654 &lt;tag&gt; &amp; &copy;</p>")).toBe("Ваш код: 987\u2011654 <tag> & ©");
  });

  it("prefers the plain part of a multipart message and leaves the HTML part alone", async () => {
    const raw = [
      "From: a@example.com", "Subject: alt", "MIME-Version: 1.0",
      "Content-Type: multipart/alternative; boundary=XX", "",
      "--XX", "Content-Type: text/plain", "", "plain part 111222",
      "--XX", "Content-Type: text/html", "", "<p>html part <b>333444</b></p>", "--XX--", "",
    ].join("\r\n");
    const mail = await simpleParser(raw, OPTIONS);
    expect(mail.text?.trim()).toBe("plain part 111222");
    expect(mail.html).toContain("333444");
  });

  it("answers within seconds for hostile nesting and for very many siblings", async () => {
    const started = Date.now();
    await textOf("<div>".repeat(20_000) + "x" + "</div>".repeat(20_000));
    const wide = await textOf("<p>" + "<b>a</b>".repeat(20_000) + "</p>");
    await textOf("<a href='h'>".repeat(5_000) + "x" + "</a>".repeat(5_000));
    expect(wide.length).toBe(20_000);
    // 50 ms on a laptop for all three; a quadratic walk over 20,000 nodes takes minutes.
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
