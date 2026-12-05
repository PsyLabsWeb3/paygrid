import test from "node:test";
import assert from "node:assert/strict";
import type { Env } from "../config/env.js";
import { brifunaAuthEnv } from "../brifuna/auth.js";

const base = {
  PRIVY_APP_ID: "paygrid-app", PRIVY_APP_SECRET: "paygrid-secret",
  PRIVY_JWT_VERIFICATION_KEY: "paygrid-verification",
} as Env;
test("Brifuna reuses Paygrid credentials only for the same Privy app", () => {
  const same = brifunaAuthEnv(base);
  assert.equal(same.PRIVY_APP_ID, base.PRIVY_APP_ID);
  assert.equal(same.PRIVY_APP_SECRET, base.PRIVY_APP_SECRET);
  assert.equal(same.PRIVY_JWT_VERIFICATION_KEY, base.PRIVY_JWT_VERIFICATION_KEY);
});
test("a different Brifuna app never inherits Paygrid's secret or verification key", () => {
  const source = { ...base, BRIFUNA_PRIVY_APP_ID: "brifuna-app" };
  const scoped = brifunaAuthEnv(source);
  assert.equal(scoped.PRIVY_APP_ID, "brifuna-app");
  assert.equal(scoped.PRIVY_APP_SECRET, undefined);
  assert.equal(scoped.PRIVY_JWT_VERIFICATION_KEY, undefined);
  assert.equal(source.PRIVY_APP_ID, "paygrid-app");
});
test("dedicated Brifuna credentials override only its own verifier", () => {
  const source = {
    ...base, BRIFUNA_PRIVY_APP_ID: "brifuna-app",
    BRIFUNA_PRIVY_APP_SECRET: "brifuna-secret",
    BRIFUNA_PRIVY_JWT_VERIFICATION_KEY: "brifuna-verification",
  };
  const scoped = brifunaAuthEnv(source);
  assert.equal(scoped.PRIVY_APP_SECRET, "brifuna-secret");
  assert.equal(scoped.PRIVY_JWT_VERIFICATION_KEY, "brifuna-verification");
  assert.equal(source.PRIVY_APP_SECRET, "paygrid-secret");
});
