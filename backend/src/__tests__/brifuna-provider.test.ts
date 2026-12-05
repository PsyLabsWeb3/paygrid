import test from "node:test";
import assert from "node:assert/strict";
import { ReelMotion } from "../brifuna/provider.js";

function provider(data: unknown) {
  const request: typeof fetch = async () => Response.json({ data });
  return new ReelMotion("test-key", request);
}

test("ReelMotion reads the authenticated API's nested token balance", async () => {
  assert.equal(await provider({ tokens: { balance: 354 } }).balance(), 354);
  assert.equal(await provider({ tokens: { balance: 0 } }).balance(), 0);
});

test("an unconfirmed provider balance cannot be used to reserve customer purchases", async () => {
  for (const data of [null, undefined, [], {}, { tokens: null }, { tokens: [] },
    { tokens: { balance: "354" } }, { tokens: { balance: -1 } },
    { tokens: { balance: 3.5 } }, { tokens: { balance: Number.MAX_SAFE_INTEGER + 1 } },
    { tokens: { balance: null }, balance: 354 }]) {
    await assert.rejects(provider(data).balance(), { code: "PROVIDER_BALANCE_INVALID" });
  }
});

test("balance checks only read the profile and keep credentials in the authorization header", async () => {
  const calls: { url: string; options?: RequestInit }[] = [];
  const request: typeof fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json({ data: { tokens: { balance: 15 } } });
  };
  assert.equal(await new ReelMotion("test-key", request).balance(), 15);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://backend.reelmotion.ai/api/v1/me");
  assert.equal(calls[0].options?.method, "GET");
  assert.equal(calls[0].options?.body, undefined);
  assert.equal(new Headers(calls[0].options?.headers).get("Authorization"), "Bearer test-key");
});
