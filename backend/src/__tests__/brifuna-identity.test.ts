import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { SelfGate } from "../brifuna/identity.js";
import { checkSelfSignature } from "../brifuna/self-check.js";

const keys = [generatePrivateKey(), generatePrivateKey()] as const;
const addresses = keys.map(key => privateKeyToAccount(key).address);
const selfProvider = "0x0000000000000000000000000000000000000001";

function fixture(signer = 0) {
  const state = { count: 2n, verified: true, fresh: true, provider: selfProvider };
  const gate = new SelfGate(keys[signer], "http://127.0.0.1:1");
  const signerIndex = (key: string) => addresses.findIndex(address => key.toLowerCase().endsWith(address.slice(2).toLowerCase()));
  // Replace only registry I/O. Request signing, signature recovery, proof policy,
  // provider checks and replay detection use the pinned production SDK.
  const registry = {
    isVerifiedAgent: async (key: string) => state.verified && signerIndex(key) >= 0,
    getAgentId: async (key: string) => signerIndex(key) < 0 ? 0n : BigInt(172 + signerIndex(key)),
    isProofFresh: async () => state.fresh,
    proofExpiresAt: async () => BigInt(Math.floor(Date.now() / 1000) + (state.fresh ? 3600 : -3600)),
    getHumanNullifier: async () => 123n,
    getAgentCountForHuman: async () => state.count,
    getProofProvider: async () => state.provider,
    selfProofProvider: async () => selfProvider,
  };
  (gate as unknown as { verifier: { registry: typeof registry } }).verifier.registry = registry;
  return { gate, state };
}

test("Brifuna verifies either of two signer keys backed by the same human", async () => {
  for (const signer of [0, 1]) {
    const { gate } = fixture(signer);
    const identity = await checkSelfSignature(gate);
    assert.equal(identity.agentAddress, addresses[signer]);
    assert.equal(identity.agentId, String(172 + signer));
  }
});

test("the preflight rejects a signer exceeding Brifuna's explicit two-agent policy", async () => {
  const { gate, state } = fixture();
  state.count = 3n;
  await assert.rejects(checkSelfSignature(gate), { code: "SELF_REJECTED" });
});

test("allowing two agents still rejects missing human verification, expired proof and another provider", async () => {
  for (const change of [
    { verified: false },
    { fresh: false },
    { provider: "0x0000000000000000000000000000000000000002" },
  ]) {
    const { gate, state } = fixture();
    Object.assign(state, change);
    await assert.rejects(checkSelfSignature(gate), { code: "SELF_REJECTED" });
  }
});

test("allowing two agents keeps raw-body integrity and signature replay protection", async () => {
  const path = "/api/brifuna/preflight", body = '{"purpose":"integrity-test"}';
  const tampered = fixture().gate;
  const tamperedHeaders = await tampered.sign(path, body);
  await assert.rejects(tampered.verify(path, body + " ", tamperedHeaders), { code: "SELF_REJECTED" });

  const replay = fixture().gate;
  const headers = await replay.sign(path, body);
  assert.equal((await replay.verify(path, body, headers)).agentId, "172");
  await assert.rejects(replay.verify(path, body, headers), { code: "SELF_REJECTED" });
});

test("an agent with no signing key cannot pass the signature preflight", async () => {
  const gate = new SelfGate(undefined, "http://127.0.0.1:1");
  await assert.rejects(checkSelfSignature(gate), { code: "SELF_SIGNER_MISSING" });
});
