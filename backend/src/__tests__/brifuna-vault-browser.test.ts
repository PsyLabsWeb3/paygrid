import test from "node:test";
import assert from "node:assert/strict";
import { inspectVaultBrowser } from "../brifuna/vault-browser.js";

test("the Vault browser diagnostic navigates only to the public supplier and closes without fills", async () => {
  let closed = 0;
  const result = await inspectVaultBrowser("private-key", undefined, async options => {
    assert.equal(options.proxyUrl, "wss://proxy.agentvault.io/v1");
    assert.equal(options.strictApproval, true);
    assert.equal(options.resume, false);
    return {
      newPage: async () => ({ goto: async url => {
        assert.equal(url, "https://reelmotion.ai/");
        return { url: "https://www.reelmotion.ai/" };
      } }),
      outcome: async () => ({ filledFieldKinds: [], credentialWrites: [], confirmationDetected: false }),
      close: async () => { closed++; },
    };
  });
  assert.equal(closed, 1);
  assert.equal(result.checkoutVerified, false);
  assert.equal(result.sessionClosed, true);
  assert.doesNotMatch(JSON.stringify(result), /private-key/);
});

test("a lookalike proxy receives no key and a navigation error still closes the session", async () => {
  let launched = false, closed = false;
  const launch = async () => {
    launched = true;
    return {
      newPage: async () => ({ goto: async () => { throw new Error("private-key https://private-checkout"); } }),
      outcome: async () => ({ filledFieldKinds: [], credentialWrites: [], confirmationDetected: false }),
      close: async () => { closed = true; },
    };
  };
  for (const url of ["ws://proxy.agentvault.io/v1", "wss://proxy.agentvault.io.evil.example/v1",
    "wss://proxy.agentvault.io/v1?key=private", "wss://user@proxy.agentvault.io/v1"])
    await assert.rejects(inspectVaultBrowser("private-key", url, launch), { code: "VAULT_PROXY_UNSUPPORTED" });
  assert.equal(launched, false);
  await assert.rejects(inspectVaultBrowser("private-key", undefined, launch), error => {
    assert.equal((error as { code: string }).code, "VAULT_BROWSER_UNAVAILABLE");
    assert.doesNotMatch(String(error), /private-key|private-checkout/);
    return true;
  });
  assert.equal(closed, true);
});

test("unexpected supplier redirects or session activity cannot pass a read-only check", async () => {
  for (const [url, filledFieldKinds, expected] of [
    ["https://reelmotion.ai.evil.example/", [], "VAULT_SUPPLIER_REDIRECT"],
    ["https://reelmotion.ai/", ["card"], "VAULT_UNEXPECTED_ACTIVITY"],
  ] as const) {
    let closed = false;
    await assert.rejects(inspectVaultBrowser("private-key", undefined, async () => ({
      newPage: async () => ({ goto: async () => ({ url }) }),
      outcome: async () => ({ filledFieldKinds: [...filledFieldKinds], credentialWrites: [], confirmationDetected: false }),
      close: async () => { closed = true; },
    })), { code: expected });
    assert.equal(closed, true);
  }
});
