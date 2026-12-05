import { loadEnv, type Env } from "./config/env.js";
import { missingConfiguration, getBrifuna } from "./brifuna/runtime.js";
import { createPublicClient, http, erc20Abi } from "viem";
import { celo } from "viem/chains";
import { SelfAgent } from "@selfxyz/agent-sdk";
import { SELF_REGISTRY, USDC } from "./brifuna/types.js";
import { priceCredits } from "./brifuna/pricing.js";
const missing = [...missingConfiguration(process.env as unknown as Env),
  ...["PAYGRID_LINK_ADDRESS", "PAYGRID_ROUTER_ADDRESS", "BACKEND_WALLET_PRIVATE_KEY"]
    .filter(name => !process.env[name])];
const report: Record<string, unknown> = {
  mainnetOnly: true, feeBps: 50, batchSize: 3, missing,
  altana: { status: "deferred", reason: "No verified grant/payment/revocation evidence; the MVP uses customer-signed Privy payments." },
  sendsTransactions: false, createsGenerations: false,
};
async function main() {
  if (missing.length) { report.ready = false; process.exitCode = 1; return; }
  const env = loadEnv(), service = getBrifuna(env);
  const rpc = createPublicClient({ chain: celo, transport: http(env.CELO_RPC_URL) });
  const agent = new SelfAgent({ privateKey: env.BRIFUNA_SELF_AGENT_PRIVATE_KEY, registryAddress: SELF_REGISTRY, rpcUrl: env.CELO_RPC_URL });
  const [chain, decimals, models, balance, info] = await Promise.all([
    rpc.getChainId(), rpc.readContract({ address: USDC, abi: erc20Abi, functionName: "decimals" }),
    service.provider.catalog(), service.provider.balance(), agent.getInfo(), service.store.health(),
  ]);
  const supported = await fetch("https://api.x402.celo.org/supported", { signal: AbortSignal.timeout(20_000) }).then(r=>{
    if (!r.ok) throw new Error("Facilitator discovery failed");
    return r.json();
  }) as {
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
    facilitatorExactV2,
  };
  report.ready = chain===42220 && decimals===6 && batchCredits!==null && balance>=batchCredits &&
    info.isVerified && info.isProofFresh && facilitatorExactV2;
  report.activation = "A real named-user canary is still needed to prove settlement credentials, PayTo attribution and delivery.";
  if (!report.ready) process.exitCode = 1;
}
main().catch(()=>{report.ready=false;report.error="PREFLIGHT_FAILED";process.exitCode=1;})
  .finally(()=>console.log(JSON.stringify(report,null,2)));
