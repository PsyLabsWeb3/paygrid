import "dotenv/config";
import { config } from "dotenv";
import { formatUnits } from "viem";
import { ReelMotion } from "./brifuna/provider.js";
import { priceCredits } from "./brifuna/pricing.js";
import { BrifunaError } from "./brifuna/types.js";

config({ path: process.env.BRIFUNA_ENV_FILE ?? ".env.brifuna" });
const report: Record<string, unknown> = {
  ready: false, sendsTransactions: false, createsGenerations: false,
};
async function main() {
  if (!process.env.REELMOTION_API_KEY) {
    report.missing = ["REELMOTION_API_KEY"];
    process.exitCode = 1;
    return;
  }
  const provider = new ReelMotion(process.env.REELMOTION_API_KEY);
  const [models, credits] = await Promise.all([provider.catalog(), provider.balance()]);
  const modelId = process.env.BRIFUNA_IMAGE_MODEL || "nano-banana-2";
  const model = models.find(item => item.id === modelId && item.type === "image");
  const imageCredits = model?.pricing.tokens_per_image;
  const referencesSupported = model?.params?.includes("reference_images") === true;
  const squareFormatSupported = model?.aspect_ratios?.includes("1:1") === true;
  if (typeof imageCredits !== "number" || !referencesSupported || !squareFormatSupported) {
    report.checks = { credits, modelId, referencesSupported, squareFormatSupported };
    throw new BrifunaError(503, "PROVIDER_MODEL_UNSUPPORTED", "Modelo no disponible para el lote.");
  }
  const batchCredits = imageCredits * 3;
  const quote = priceCredits(batchCredits);
  report.checks = { credits, modelId, referencesSupported, squareFormatSupported,
    batchCredits, quote: { ...quote, totalUsdc: formatUnits(BigInt(quote.totalAtomic), 6) } };
  report.ready = credits >= batchCredits;
  if (!report.ready) { report.error = "PROVIDER_INSUFFICIENT_CREDITS"; process.exitCode = 1; }
}
main().catch(error => {
  report.error = error instanceof BrifunaError ? error.code : "PROVIDER_CHECK_FAILED";
  process.exitCode = 1;
}).finally(() => console.log(JSON.stringify(report, null, 2)));
