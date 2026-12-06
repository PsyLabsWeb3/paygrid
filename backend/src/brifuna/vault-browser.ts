import { BrifunaError } from "./types.js";

type ProbeBrowser = {
  newPage(): Promise<{ goto(url: string, options: { timeout: number }): Promise<{ url: string }> }>;
  outcome(): Promise<{ filledFieldKinds: string[]; credentialWrites: string[]; confirmationDetected: boolean }>;
  close(): Promise<void>;
};
type Launch = (options: {
  apiKey: string; proxyUrl: string; tunnel: boolean; strictApproval: boolean;
  actionTimeoutMs: number; resume: boolean;
}) => Promise<ProbeBrowser>;

/** Connectivity only: no billing link, clicks, fills or order submission. */
export async function inspectVaultBrowser(key: string,
  proxyUrl = "wss://proxy.agentvault.io/v1", launch?: Launch) {
  let proxy: URL;
  try { proxy = new URL(proxyUrl); }
  catch { throw new BrifunaError(503, "VAULT_PROXY_UNSUPPORTED", "Revisa la URL oficial del proxy de Agent Vault."); }
  if (proxy.origin !== "wss://proxy.agentvault.io" || proxy.pathname !== "/v1" ||
    proxy.username || proxy.password || proxy.search || proxy.hash)
    throw new BrifunaError(503, "VAULT_PROXY_UNSUPPORTED", "Revisa la URL oficial del proxy de Agent Vault.");

  let browser: ProbeBrowser | undefined;
  try {
    const connect = launch ?? (await import("@agentvault/playwright")).chromium.launch;
    browser = await connect({ apiKey: key, proxyUrl: proxy.href, tunnel: false,
      strictApproval: true, actionTimeoutMs: 45_000, resume: false });
    const page = await browser.newPage();
    const result = await page.goto("https://reelmotion.ai/", { timeout: 45_000 });
    const url = new URL(result.url);
    if (url.protocol !== "https:" || !["reelmotion.ai", "www.reelmotion.ai"].includes(url.hostname))
      throw new BrifunaError(503, "VAULT_SUPPLIER_REDIRECT", "La página no terminó en el dominio previsto de ReelMotion.");
    const outcome = await browser.outcome();
    if (outcome.filledFieldKinds.length || outcome.credentialWrites.length || outcome.confirmationDetected)
      throw new BrifunaError(503, "VAULT_UNEXPECTED_ACTIVITY", "La sesión de diagnóstico no quedó vacía de operaciones.");
    await browser.close();
    browser = undefined;
    return { browserConnected: true, supplierPublicPageOpened: true, sessionClosed: true,
      filledFields: 0, credentialWrites: 0, checkoutVerified: false };
  } catch (error) {
    if (error instanceof BrifunaError) throw error;
    // SDK errors can include page URLs or credentials. Never forward their text.
    throw new BrifunaError(503, "VAULT_BROWSER_UNAVAILABLE", "No se pudo completar la conexión del navegador de Agent Vault.");
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
