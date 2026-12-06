import test from "node:test";
import assert from "node:assert/strict";
import { inspectVaultAccess } from "../brifuna/vault.js";

test("Vault diagnostics expose counts rather than credentials, card details or personal tokens", async () => {
  const request: typeof fetch = async () => Response.json({
    userId: "private-user", cards: [{ nickname: "Brifuna · ReelMotion", last4: "4242",
      number: "av_card_private", cvv: "av_cvv_private" }],
    identity: [{ tokens: { email: "av_email_private" } }], addresses: [], logins: [],
    connection: { testCard: false },
  });
  const result = await inspectVaultAccess("private-api-key", undefined, request);
  assert.equal(result.expectedCatalog, true);
  assert.equal(result.checkoutVerified, false);
  assert.equal(result.limitsVerified, false);
  assert.doesNotMatch(JSON.stringify(result), /private|4242|cvv|email/);
  const broad: typeof fetch = async () => Response.json({
    cards: [{ nickname: "Brifuna · ReelMotion" }, { nickname: "Other card" }], logins: [{}], wallets: [{}],
  });
  assert.equal((await inspectVaultAccess("private-api-key", undefined, broad)).expectedCatalog, false);
});

test("a configured lookalike host never receives the Vault credential", async () => {
  let requests = 0;
  const request: typeof fetch = async () => { requests++; return Response.json({}); };
  for (const url of ["https://api.agentvault.io.evil.example", "http://api.agentvault.io",
    "https://api.agentvault.io/redirect", "https://user@api.agentvault.io", "https://api.agentvault.io?next=other"])
    await assert.rejects(inspectVaultAccess("private-api-key", url, request), { code: "VAULT_HOST_UNSUPPORTED" });
  assert.equal(requests, 0);
});

test("a rejected key does not expose a response that may contain credentials", async () => {
  const request: typeof fetch = async () => Response.json({ error: "private-api-key" }, { status: 401 });
  await assert.rejects(inspectVaultAccess("private-api-key", undefined, request), error => {
    assert.equal((error as { code: string }).code, "VAULT_KEY_REJECTED");
    assert.doesNotMatch(String(error), /private-api-key/);
    return true;
  });
});
