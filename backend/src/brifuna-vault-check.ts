import "dotenv/config";
import { config } from "dotenv";
import { inspectVaultAccess } from "./brifuna/vault.js";
import { inspectVaultBrowser } from "./brifuna/vault-browser.js";
import { BrifunaError } from "./brifuna/types.js";

config({ path: process.env.BRIFUNA_ENV_FILE ?? ".env.brifuna" });
const report: Record<string, unknown> = {
  connected: false, sendsTransactions: false, createsGenerations: false, submitsCardOrders: false,
};
async function main() {
  if (process.argv.slice(2).some(arg => arg !== "--browser")) {
    report.error = "VAULT_CHECK_ARGUMENT_INVALID";
    process.exitCode = 1;
    return;
  }
  if (!process.env.SELF_AGENT_PAY_API_KEY) {
    report.missing = ["SELF_AGENT_PAY_API_KEY"];
    process.exitCode = 1;
    return;
  }
  const checks = await inspectVaultAccess(process.env.SELF_AGENT_PAY_API_KEY,
    process.env.SELF_AGENT_PAY_API_URL || "https://api.agentvault.io");
  Object.assign(report, checks);
  report.note = "El catálogo visible no demuestra todos los permisos ni los límites: comprobarlos también en el panel de Agent Vault.";
  if (!checks.expectedCatalog || checks.testCard !== false) {
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--browser")) Object.assign(report,
    await inspectVaultBrowser(process.env.SELF_AGENT_PAY_API_KEY,
      process.env.SELF_AGENT_PAY_PROXY_URL || "wss://proxy.agentvault.io/v1"));
}
main().catch(error => {
  report.error = error instanceof BrifunaError ? error.code : "VAULT_CHECK_FAILED";
  process.exitCode = 1;
}).finally(() => console.log(JSON.stringify(report, null, 2)));
