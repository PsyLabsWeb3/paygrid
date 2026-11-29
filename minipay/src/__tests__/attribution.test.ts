import assert from "node:assert/strict";
import test from "node:test";
import { codeFromHostname, fromDataSuffix } from "@celo/attribution-tags";
import { decodeFunctionData, encodeFunctionData, erc20Abi } from "viem";
import { withAttribution } from "../lib/attribution";
import { appConfig } from "../lib/env";

test("web and MiniPay calldata includes the assigned code and preserves the payment", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldCode = appConfig.attributionCode;
  Object.defineProperty(globalThis, "window", { value: { location: { hostname: "www.celopaygrid.xyz" } }, configurable: true });
  appConfig.attributionCode = "celo_ae5b04e775d0";
  try {
    const to = "0x0000000000000000000000000000000000000001";
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, 100000n] });
    const tagged = withAttribution(data);
    assert.ok(tagged.startsWith(data));
    assert.deepEqual(fromDataSuffix(tagged)?.codes, [codeFromHostname("celopaygrid.xyz"), appConfig.attributionCode]);
    assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: tagged }), { functionName: "transfer", args: [to, 100000n] });
  } finally {
    appConfig.attributionCode = oldCode;
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("server rendering leaves attribution to the browser that will submit the transaction", () => {
  assert.equal(withAttribution("0x1234"), "0x1234");
});
