import { keccak256, toBytes, type Address, type Hex } from "viem";
import { digest } from "../x402/security.js";
import { BrifunaError, type Order, type Quote } from "./types.js";
export function priceCredits(credits: number) {
  if (!Number.isSafeInteger(credits) || credits <= 0 || credits > 1_000_000)
    throw new BrifunaError(503, "INVALID_PROVIDER_PRICE", "No se pudo confirmar el coste de generación.");
  const base = BigInt(credits) * 10_000n;
  const fee = (base + 199n) / 200n;
  return { baseAtomic: base.toString(), feeAtomic: fee.toString(), totalAtomic: (base + fee).toString() };
}
export function contentHash(order: Pick<Order, "brand" | "brief" | "proposals">) {
  return "0x" + digest({ brand: order.brand, brief: order.brief, proposals: order.proposals });
}
export function approvalData(ownerId: string, orderId: string, quote: Quote) {
  return {
    domain: { name: "Brifuna", version: "1", chainId: 42220, verifyingContract: quote.payTo as Address },
    primaryType: "PurchaseApproval" as const,
    types: { PurchaseApproval: [
      { name: "owner", type: "bytes32" }, { name: "orderId", type: "string" },
      { name: "quoteId", type: "string" }, { name: "contentHash", type: "bytes32" },
      { name: "payer", type: "address" }, { name: "agent", type: "address" },
      { name: "asset", type: "address" }, { name: "payTo", type: "address" },
      { name: "amount", type: "uint256" }, { name: "expiresAt", type: "uint256" },
      { name: "nonce", type: "bytes32" },
    ] },
    message: {
      owner: keccak256(toBytes(ownerId)), orderId, quoteId: quote.id,
      contentHash: quote.contentHash as Hex, payer: quote.payer as Address,
      agent: quote.agent as Address, asset: quote.asset, payTo: quote.payTo as Address,
      amount: quote.totalAtomic, expiresAt: String(Math.floor(Date.parse(quote.expiresAt) / 1000)),
      nonce: quote.nonce as Hex,
    },
  };
}
