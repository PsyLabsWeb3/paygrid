import { loadEnv, type Env } from "./config/env.js";
import { missingConfiguration, getBrifuna } from "./brifuna/runtime.js";
import { createPublicClient, http, erc20Abi } from "viem";
import { celo } from "viem/chains";
import { SelfAgent } from "@selfxyz/agent-sdk";
import { ZodError } from "zod";
import { BrifunaError, SELF_REGISTRY, USDC } from "./brifuna/types.js";
import { priceCredits } from "./brifuna/pricing.js";
import { BRIFUNA_SELF_AGENT_LIMIT } from "./brifuna/identity.js";
import { checkSelfSignature } from "./brifuna/self-check.js";
const missing = [...missingConfiguration(process.env as unknown as Env),
  ...["PAYGRID_LINK_ADDRESS", "PAYGRID_ROUTER_ADDRESS", "BACKEND_WALLET_PRIVATE_KEY"]
    .filter(name => !process.env[name])];
const report: Record<string, unknown> = {
  mainnetOnly: true, feeBps: 50, batchSize: 3, missing,
  altana: { status: "deferred", reason: "No verified grant/payment/revocation evidence; the MVP uses customer-signed Privy payments." },
  sendsTransactions: false, createsGenerations: false,
};
async function checked<T>(name: string, action: () => T | Promise<T>): Promise<T> {
  try { return await action(); }
  catch (error) { report.failedCheck ??= name; throw error; }
}
async function main() {
  if (missing.length) { report.ready = false; process.exitCode = 1; return; }
  const env = await checked("configuration", () => loadEnv());
  const service = await checked("initialization_and_signer", () => getBrifuna(env));
  const rpc = createPublicClient({ chain: celo, transport: http(env.CELO_RPC_URL) });
  const agent = new SelfAgent({ privateKey: env.BRIFUNA_SELF_AGENT_PRIVATE_KEY, registryAddress: SELF_REGISTRY, rpcUrl: env.CELO_RPC_URL });
  const [chain, decimals, models, balance, info] = await Promise.all([
    checked("rpc_chain", () => rpc.getChainId()),
    checked("usdc_decimals", () => rpc.readContract({ address: USDC, abi: erc20Abi, functionName: "decimals" })),
    checked("provider_catalog", () => service.provider.catalog()),
    checked("provider_balance", () => service.provider.balance()),
    checked("self_registration", () => agent.getInfo()),
    checked("database", () => service.store.health()),
  ]);
  const supported = await checked("facilitator", () => fetch("https://api.x402.celo.org/supported", { signal: AbortSignal.timeout(20_000) }).then(r=>{
    if (!r.ok) throw new Error("Facilitator discovery failed");
    return r.json();
  })) as {
    kinds: { x402Version: number; scheme: string; network: string }[];
  };
  const model = models.find(m=>m.id===(env.BRIFUNA_IMAGE_MODEL??"nano-banana-2") && m.type==="image");
  const unitCredits = model?.pricing.tokens_per_image;
  const modelSupported = model?.params?.includes("reference_images") === true &&
    model?.aspect_ratios?.includes("1:1") === true && typeof unitCredits === "number" &&
    Number.isSafeInteger(unitCredits) && unitCredits > 0;
  const batchCredits = modelSupported ? (unitCredits as number) * 3 : null;
  const facilitatorExactV2 = supported.kinds.some(k=>k.x402Version===2&&k.scheme==="exact"&&k.network==="eip155:42220");
  report.checks = {
    chainId: chain, usdcDecimals: decimals, modelSupported, batchCredits,
    quote: batchCredits === null ? null : priceCredits(batchCredits),
    providerCredits: balance, selfAgentId: info.agentId.toString(),
    selfVerified: info.isVerified, selfProofFresh: info.isProofFresh,
    selfAgentCount: info.agentCount.toString(), selfAgentLimit: BRIFUNA_SELF_AGENT_LIMIT,
    selfSignatureVerified: false,
    facilitatorExactV2,
  };
  const signatureIdentity = await checked("self_signature", () => checkSelfSignature(service.identity));
  const signatureMatches = signatureIdentity.agentAddress.toLowerCase() === env.BRIFUNA_SELF_AGENT_ADDRESS!.toLowerCase() &&
    signatureIdentity.agentId === info.agentId.toString();
  if (!signatureMatches) {
    report.failedCheck = "self_signature";
    throw new BrifunaError(503, "SELF_SIGNER_MISMATCH", "El firmante no coincide con el registro Self.");
  }
  (report.checks as Record<string, unknown>).selfSignatureVerified = true;
  report.ready = chain===42220 && decimals===6 && batchCredits!==null && balance>=batchCredits &&
    info.isVerified && info.isProofFresh && signatureMatches && facilitatorExactV2;
  report.activation = "A real named-user canary is still needed to prove settlement credentials, PayTo attribution and delivery.";
  if (!report.ready) process.exitCode = 1;
}
main().catch(error=>{
  report.ready=false;
  report.error=error instanceof BrifunaError ? error.code : "PREFLIGHT_FAILED";
  if (error instanceof ZodError) report.invalidFields=[...new Set(error.issues.map(issue=>issue.path.join(".")))];
  process.exitCode=1;
})
  .finally(()=>console.log(JSON.stringify(report,null,2)));
