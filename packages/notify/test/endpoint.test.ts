import { describe, expect, test } from "vitest";
import { allowedEndpoint } from "../src/index.js";

describe("push endpoints", () => {
  test("the browsers' push services are allowed", () => {
    for (const e of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://web.push.apple.com/QG", "https://api.push.apple.com/3/device/x"]) {
      expect(allowedEndpoint(e, false)).toBe(true);
    }
  });
  test("anything else is refused: other hosts, plain http, ports, look-alikes, internal addresses", () => {
    for (const e of ["https://evil.example/push", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com.evil.example/x",
      "https://169.254.169.254/latest", "http://127.0.0.1:9999/x", "not a url", `https://fcm.googleapis.com/${"a".repeat(1100)}`]) {
      expect(allowedEndpoint(e, false)).toBe(false);
    }
  });
  test("a local stand-in is allowed only on the dev chain", () => {
    expect(allowedEndpoint("http://127.0.0.1:4555/push", true)).toBe(true);
    expect(allowedEndpoint("http://localhost:4555/push", true)).toBe(false);
  });
});

import { vapidSubject } from "../src/index.js";
describe("VAPID subject", () => {
  test("prefers the configured contact, then an https origin, then a dev-only placeholder", () => {
    expect(vapidSubject({ VAPID_SUBJECT: "mailto:ops@example.org", RP_ORIGIN: "https://app.example" })).toBe("mailto:ops@example.org");
    expect(vapidSubject({ RP_ORIGIN: "https://app.example" })).toBe("https://app.example");
    expect(vapidSubject({ RP_ORIGIN: "http://localhost:3000", DEV_CHAIN: "true" })).toBe("mailto:dev@localhost");
    expect(vapidSubject({ RP_ORIGIN: "http://localhost:3000" })).toBeNull();
    expect(vapidSubject({ VAPID_SUBJECT: "http://x", RP_ORIGIN: "http://y" })).toBeNull();
  });
});
