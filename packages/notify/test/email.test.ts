import { createServer, type AddressInfo } from "node:net";
import { describe, expect, test } from "vitest";
import { emailTransport, formatMessage, normaliseEmail, notificationEmail, smtpSend } from "../src/email.js";

describe("email settings (ADR-196)", () => {
  test("off unless the operator sets it up; dev writes to the outbox; SMTP needs a from address", () => {
    expect(emailTransport({})).toBeNull();
    expect(emailTransport({ SMTP_URL: "smtp://u:p@mail.example:587" })).toBeNull();
    expect(emailTransport({ SMTP_URL: "smtp://u:p@mail.example:587", EMAIL_FROM: "Tsunagu <hi@example.com>" })).toMatchObject({ kind: "smtp", from: "Tsunagu <hi@example.com>" });
    expect(emailTransport({ SMTP_URL: "http://nope", EMAIL_FROM: "x@y.z" })).toBeNull();
    expect(emailTransport({ EMAIL_TRANSPORT: "dev" })).toMatchObject({ kind: "dev" });
    expect(emailTransport({ EMAIL_TRANSPORT: "dev", RP_ORIGIN: "http://localhost:3000" })).toMatchObject({ kind: "dev" });
  });

  test("the dev outbox is never used on a public (https) server, where its codes would be readable (follow-up N6)", () => {
    expect(emailTransport({ EMAIL_TRANSPORT: "dev", RP_ORIGIN: "https://tsunagu.example" })).toBeNull();
    // Real mail set up beside it still goes out.
    expect(emailTransport({ EMAIL_TRANSPORT: "dev", RP_ORIGIN: "HTTPS://tsunagu.example", SMTP_URL: "smtp://u:p@mail.example:587", EMAIL_FROM: "x@y.z" })).toMatchObject({ kind: "smtp" });
  });

  test("addresses are checked as typed", () => {
    expect(normaliseEmail("  hana@example.com ")).toBe("hana@example.com");
    for (const bad of ["", "hana", "hana@", "@example.com", "a b@example.com", "hana@example", 42, null]) expect(normaliseEmail(bad)).toBeNull();
  });

  test("a message is encoded with CRLF, base64 body and an encoded non-ASCII subject; no header injection", () => {
    const m = formatMessage({ from: "Tsunagu <hi@example.com>", to: "hana@example.com", subject: "Refund ✓\r\nBcc: evil@example.com", text: "Line one\nLine two" });
    expect(m).toContain("From: Tsunagu <hi@example.com>\r\n");
    expect(m).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
    expect(m).not.toContain("\r\nBcc:");
    const body = m.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
    expect(Buffer.from(body, "base64").toString("utf8")).toBe("Line one\r\nLine two");
  });

  test("the notification email carries the link and how to stop", () => {
    const e = notificationEmail("https://tsunagu.example", { title: "Hana refunded you 10 CKB", body: "It's back in your pocket.", url: "/purchases" });
    expect(e.subject).toBe("Hana refunded you 10 CKB");
    expect(e.text).toContain("https://tsunagu.example/purchases");
    expect(e.text).toContain("Remove it there any time");
  });
});

describe("smtpSend against a local SMTP server", () => {
  test("greets, authenticates, sends the message and quits", async () => {
    const seen: string[] = [];
    let data = "";
    const server = createServer((sock) => {
      sock.setEncoding("utf8");
      let inData = false;
      sock.write("220 test ready\r\n");
      let buf = "";
      sock.on("data", (d: string) => {
        buf += d;
        let i: number;
        while ((i = buf.indexOf("\r\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (inData) {
            if (line === ".") { inData = false; sock.write("250 queued\r\n"); } else data += `${line}\n`;
            continue;
          }
          seen.push(line);
          if (line.startsWith("EHLO")) sock.write("250-test\r\n250 AUTH PLAIN\r\n");
          else if (line.startsWith("AUTH PLAIN")) sock.write("235 ok\r\n");
          else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) sock.write("250 ok\r\n");
          else if (line === "DATA") { inData = true; sock.write("354 go\r\n"); }
          else if (line === "QUIT") { sock.write("221 bye\r\n"); sock.end(); }
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      const url = new URL(`smtp://hana%40example.com:s3cret@127.0.0.1:${port}?tls=off`);
      await smtpSend({ kind: "smtp", url, from: "Tsunagu <hi@example.com>" }, "fan@example.com", formatMessage({ from: "Tsunagu <hi@example.com>", to: "fan@example.com", subject: "Hi", text: ".dot line" }), 5000);
    } finally { server.close(); }
    expect(seen[0]).toBe("EHLO tsunagu");
    expect(Buffer.from(seen[1]!.replace("AUTH PLAIN ", ""), "base64").toString()).toBe("\0hana@example.com\0s3cret");
    expect(seen).toContain("MAIL FROM:<hi@example.com>");
    expect(seen).toContain("RCPT TO:<fan@example.com>");
    expect(seen.at(-1)).toBe("QUIT");
    expect(data).toContain("Subject: Hi");
  });

  test("refuses a plain connection to a server without STARTTLS unless told it is local", async () => {
    const server = createServer((sock) => {
      sock.write("220 hi\r\n");
      sock.on("data", () => sock.write("250 test\r\n"));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      await expect(smtpSend({ kind: "smtp", url: new URL(`smtp://127.0.0.1:${port}`), from: "x@y.z" }, "a@b.cd", "x", 3000)).rejects.toThrow(/STARTTLS/);
    } finally { server.close(); }
  });
});
