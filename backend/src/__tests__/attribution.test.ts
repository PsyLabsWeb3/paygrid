import assert from "node:assert/strict";
import test from "node:test";
import { codeFromHostname, fromDataSuffix } from "@celo/attribution-tags";
import { createWalletClient, custom, decodeFunctionData, encodeFunctionData, erc20Abi } from "viem";
import { celo } from "viem/chains";
import type { Env } from "../config/env.js";
import { withServerAttribution } from "../lib/attribution.js";

test("server attribution includes the assigned hackathon code", () => {
  const env = {
    PUBLIC_APP_URL: "https://www.celopaygrid.xyz",
    CELO_ATTRIBUTION_CODE: "celo_ae5b04e775d0",
  } as unknown as Env;
  const tagged = withServerAttribution(env, "0x1234");
  const decoded = fromDataSuffix(tagged);
  assert.ok(decoded);
  assert.ok(decoded.codes.includes("celo_ae5b04e775d0"));
});


test("server attribution preserves transfer calldata and domain analytics", () => {
  const env = { PUBLIC_APP_URL: "https://www.celopaygrid.xyz", CELO_ATTRIBUTION_CODE: "celo_ae5b04e775d0" } as Env;
  const to = "0x0000000000000000000000000000000000000001";
  const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, 100000n] });
  const tagged = withServerAttribution(env, data);
  assert.ok(tagged.startsWith(data));
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: tagged }), { functionName: "transfer", args: [to, 100000n] });
  assert.deepEqual(fromDataSuffix(tagged)?.codes, [codeFromHostname("celopaygrid.xyz"), "celo_ae5b04e775d0"]);
});

test("writeContract appends the assigned tag after ABI encoding without changing the transfer", async () => {
  const env = { PUBLIC_APP_URL: "https://celopaygrid.xyz", CELO_ATTRIBUTION_CODE: "celo_ae5b04e775d0" } as Env;
  const to = "0x0000000000000000000000000000000000000001";
  let submitted: { data: `0x${string}` } | undefined;
  const wallet = createWalletClient({
    chain: celo,
    account: "0x0000000000000000000000000000000000000002",
    transport: custom({ request: async ({ method, params }) => {
      if (method === "eth_chainId") return "0xa4ec";
      if (method === "eth_sendTransaction") {
        submitted = (params as [{ data: `0x${string}` }])[0];
        return "0x" + "ab".repeat(32);
      }
      throw new Error("Unexpected mock RPC method: " + method);
    } }),
  });
  await wallet.writeContract({
    address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C",
    abi: erc20Abi,
    functionName: "transfer",
    args: [to, 100000n],
    dataSuffix: withServerAttribution(env, "0x"),
  });
  assert.ok(submitted);
  assert.ok(fromDataSuffix(submitted.data)?.codes.includes(env.CELO_ATTRIBUTION_CODE!));
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: submitted.data }), { functionName: "transfer", args: [to, 100000n] });
  assert.deepEqual(fromDataSuffix(withServerAttribution({ ...env, CELO_ATTRIBUTION_CODE: undefined }, "0x"))?.codes, [codeFromHostname("celopaygrid.xyz")]);
});
