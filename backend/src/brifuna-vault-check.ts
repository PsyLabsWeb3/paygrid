import "dotenv/config";
import { config } from "dotenv";
import { inspectVaultAccess } from "./brifuna/vault.js";
import { BrifunaError } from "./brifuna/types.js";

config({ path: process.env.BRIFUNA_ENV_FILE ?? ".env.brifuna" });
const report: Record<string, unknown> = {
  connected: false, sendsTransactions: false, createsGenerations: false, submitsCardOrders: false,
};
async function main() {
  if (!process.env.SELF_AGENT_PAY_API_KEY) {
    report.missing = ["SELF_AGENT_PAY_API_KEY"];
    process.exitCode = 1;
    return;
  }
  const checks = await inspectVaultAccess(process.env.SELF_AGENT_PAY_API_KEY,
    process.env.SELF_AGENT_PAY_API_URL || "https://api.agentvault.io");
  Object.assign(report, checks);
  report.note = "El catálogo visible no demuestra todos los permisos ni los límites: comprobarlos también en el panel de Agent Vault.";
  if (!checks.expectedCatalog || checks.testCard === true) process.exitCode = 1;
}
main().catch(error => {
  report.error = error instanceof BrifunaError ? error.code : "VAULT_CHECK_FAILED";
  process.exitCode = 1;
}).finally(() => console.log(JSON.stringify(report, null, 2)));
