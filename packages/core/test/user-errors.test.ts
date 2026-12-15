import { describe, expect, test } from "vitest";
import { explainOutsideError } from "../src/user-errors.js";

describe("outside failures become plain sentences with a next step", () => {
  test("a device without the passkey (the audit's Firefox words) says so and where to go", () => {
    const say = explainOutsideError("NotAllowedError", "Resident credentials or empty 'allowCredentials' lists are not supported at this time.");
    expect(say).toMatch(/doesn't have your Tsunagu passkey/);
    expect(say).toMatch(/New phone and helper/);
    expect(explainOutsideError("NotSupportedError", "")).toBe(say);
  });
  test("a closed or timed-out passkey prompt", () => {
    expect(explainOutsideError("NotAllowedError", "The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.")).toMatch(/closed or timed out, so nothing changed/);
  });
  test("the pocket refusing a step (the audit's signer words) is never shown raw", () => {
    const say = explainOutsideError("Error", "balances do not match authorized TLC transitions");
    expect(say).toMatch(/Your pocket stopped this payment/);
    expect(say).not.toMatch(/TLC/);
  });
  test("the hub short of coins for a new pocket", () => {
    expect(explainOutsideError("Error", "JsValue(\"capacity not enough\")")).toMatch(/its side of the network is busy/);
  });
  test("no connection", () => {
    expect(explainOutsideError("TypeError", "Failed to fetch")).toMatch(/couldn't be reached/);
    expect(explainOutsideError("TypeError", "NetworkError when attempting to fetch resource.")).toMatch(/couldn't be reached/);
  });
  test("a passkey this device already holds is named only for the passkey's own words", () => {
    // @simplewebauthn/browser's wording, and Chrome's own.
    expect(explainOutsideError("InvalidStateError", "The authenticator was previously registered")).toMatch(/already has a Tsunagu passkey/);
    expect(explainOutsideError("InvalidStateError", "The user attempted to register an authenticator that contains one of the credentials already registered with the relying party.")).toMatch(/already has a Tsunagu passkey/);
  });
  test("a picture the browser can't decode is never called a passkey problem (QA area B)", () => {
    expect(explainOutsideError("InvalidStateError", "The source image could not be decoded.")).toBeNull();
    expect(explainOutsideError("InvalidStateError", "")).toBeNull();
  });
  test("the payment network behind Tsunagu being down is named (fan audit F-25)", () => {
    expect(explainOutsideError("Error", "Error get_channel_signing_status: hub unreachable")).toMatch(/couldn't reach the payment network/);
    expect(explainOutsideError("Error", "Request failed: 502 Bad Gateway")).toMatch(/couldn't reach the payment network/);
  });
  test("anything unknown is left to the caller's fallback", () => {
    expect(explainOutsideError("Error", "Unexpected token < in JSON at position 0")).toBeNull();
    expect(explainOutsideError("", "")).toBeNull();
  });

  test("a wallet too small to fill the pocket is told to add CKB, not that the hub is busy", () => {
    const m = "open_channel_with_external_funding: Failed to build unsigned funding tx: Failed to build CKB tx: balance capacity error: `capacity not enough: `need more capacity, value=390.00150766``";
    expect(explainOutsideError("Error", m)).toMatch(/Your wallet doesn't hold enough CKB/);
    expect(explainOutsideError("Error", "accept_channel: capacity not enough")).toMatch(/busy/);
  });
});
