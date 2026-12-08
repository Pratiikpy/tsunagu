import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { expect, test } from "@playwright/test";
import { addTipJar, person, startMining, onTestnet } from "./helpers";


const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** Decrypt a Web Push message body (RFC 8291, aes128gcm) with the browser side's keys. */
function decryptPush(body: Buffer, uaPrivate: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLen = body[20] as number;
  const asPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  const uaPublic = uaPrivate.getPublicKey();
  const ecdh = uaPrivate.computeSecret(asPublic);
  const prkKey = hmac(auth, ecdh);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])])).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  // Strip the padding: the record ends with a 0x02 delimiter followed by zeros.
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Web Push, end to end with the real worker: a creator turns notifications on, is away when a
 * treat arrives, and the worker pushes "X sent you 5 CKB" to her browser's push service (a local
 * stand-in here), encrypted to her browser's keys, once.
 */
test("a payment waiting for an away creator is pushed to her, once, readable only by her browser", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: uses a local stand-in push service, allowed only on the dev chain");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const received: Array<{ headers: IncomingMessage["headers"]; body: Buffer }> = [];
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => { received.push({ headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(201).end(); });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;

  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "nt", errors);
  await addTipJar(creator.page);

  // Her browser's subscription: its own key pair and auth secret (as PushManager would make).
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `http://127.0.0.1:${port}/push/${randomBytes(8).toString("hex")}`;
  const subscribed = await creator.page.request.post("/api/push/subscribe", { data: { endpoint, keys: { p256dh: b64url(ua.getPublicKey()), auth: b64url(auth) } } });
  expect(subscribed.status()).toBe(201);
  // Endpoints outside the browsers' push services are refused (no request forgery).
  expect((await creator.page.request.post("/api/push/subscribe", { data: { endpoint: "https://169.254.169.254/x", keys: { p256dh: b64url(ua.getPublicKey()), auth: b64url(auth) } } })).status()).toBe(400);
  // The card shows on her home (Chromium supports push).
  await creator.page.goto("/home");
  await expect(creator.page.getByTestId("notify-card")).toBeVisible();

  // She closes her pocket and goes; a fan's treat arrives and waits for her.
  await creator.page.goto("/home");
  await new Promise((r) => setTimeout(r, 30_000));
  const fan = await person(await browser.newContext(info.project.use), "nu", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-waiting")).toBeVisible({ timeout: 120_000 });

  // The worker's next pass (every minute) pushes it.
  await expect.poll(() => received.length, { timeout: 150_000, intervals: [3000] }).toBeGreaterThan(0);
  const push = received[0]!;
  expect(push.headers["content-encoding"]).toBe("aes128gcm");
  expect(push.headers.ttl).toBe("86400");
  expect(push.headers.urgency).toBe("high");
  expect(String(push.headers.authorization)).toMatch(/^vapid t=.+, k=.+/);
  const message = JSON.parse(decryptPush(push.body, ua, auth)) as { title: string; body: string; url: string };
  // What the fan sent, with what reaches her in the body (QA area F, finding 7).
  expect(message.title).toBe(`${fan.handle} sent you a 5 CKB treat while you were away`);
  expect(message.body).toContain("4.95 CKB to you");
  expect(message.url).toBe("/money/waiting");
  // Once: another worker pass does not send it again.
  await new Promise((r) => setTimeout(r, 70_000));
  expect(received).toHaveLength(1);

  // The push opens the accept screen (C_Accept): the treat is listed with the hub's return time,
  // one touch accepts it, and the fan's screen turns Paid.
  await creator.page.goto(message.url);
  await expect(creator.page.getByTestId("waiting-item")).toContainText(fan.handle);
  await expect(creator.page.getByTestId("waiting-item")).toContainText("goes back in");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-c-accept.png`, fullPage: true });
  await creator.page.getByTestId("accept-all").click();
  await expect(creator.page.getByTestId("accept-done")).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });

  // Turning it off removes the subscription.
  expect((await creator.page.request.delete("/api/push/subscribe", { data: { endpoint } })).status()).toBe(200);
  server.close();
  await stop();
  expect(errors).toEqual([]);
});
