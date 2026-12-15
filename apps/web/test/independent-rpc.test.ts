import { describe, expect, test } from "vitest";
import { networkProfile } from "@tsunagu/pocket";
import { independentRpcOrigin } from "../lib/independent-rpc";

describe("the independent node the pocket cross-checks against", () => {
  test("is the same origin the pocket uses, so the page's connect-src lets it through", () => {
    for (const network of ["testnet", "mainnet"] as const) {
      const pocketUrl = networkProfile(network).deployment?.independentCkbRpc;
      expect(pocketUrl).toBeTruthy();
      expect(independentRpcOrigin({ CKB_NETWORK: network })).toBe(new URL(pocketUrl!).origin);
    }
  });
  test("the dev chain has none", () => {
    expect(independentRpcOrigin({ DEV_CHAIN: "true", CKB_NETWORK: "testnet" })).toBeNull();
  });
});
