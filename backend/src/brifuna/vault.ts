import { z } from "zod";
import { BrifunaError } from "./types.js";

const catalogSchema = z.object({
  cards: z.array(z.object({ nickname: z.string().optional() })),
  logins: z.array(z.unknown()), wallets: z.array(z.unknown()).optional(),
  connection: z.object({ testCard: z.boolean().optional() }).optional(),
});

/** Hosted service only. This diagnostic never opens a browser or submits an order. */
export async function inspectVaultAccess(key: string, apiUrl = "https://api.agentvault.io",
  request: typeof fetch = fetch) {
  let base: URL;
  try { base = new URL(apiUrl); }
  catch { throw new BrifunaError(503, "VAULT_HOST_UNSUPPORTED", "Revisa la URL oficial de Agent Vault."); }
  if (base.origin !== "https://api.agentvault.io" || base.username || base.password ||
    base.search || base.hash || base.pathname !== "/")
    throw new BrifunaError(503, "VAULT_HOST_UNSUPPORTED", "Revisa la URL oficial de Agent Vault.");
  let response: Response;
  try {
    response = await request(new URL("/v1/tokens", base), {
      method: "GET", headers: { Authorization: "Bearer " + key }, redirect: "error",
      cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
  } catch { throw new BrifunaError(503, "VAULT_UNAVAILABLE", "No se pudo consultar Agent Vault."); }
  if (!response.ok) throw new BrifunaError(503,
    response.status === 401 ? "VAULT_KEY_REJECTED" : "VAULT_CATALOG_REJECTED",
    "Agent Vault no permitió consultar el catálogo.");
  let catalog: z.infer<typeof catalogSchema>;
  try { catalog = catalogSchema.parse(await response.json()); }
  catch { throw new BrifunaError(503, "VAULT_CATALOG_INVALID", "No se pudo confirmar el acceso de la clave."); }
  const matchingCards = catalog.cards.filter(card => card.nickname === "Brifuna · ReelMotion").length;
  return {
    connected: true, visibleCards: catalog.cards.length, matchingBrifunaCards: matchingCards,
    visibleLogins: catalog.logins.length, visibleWallets: catalog.wallets?.length ?? 0,
    testCard: catalog.connection?.testCard ?? null,
    expectedCatalog: catalog.cards.length === 1 && matchingCards === 1 && catalog.logins.length === 0 &&
      (catalog.wallets?.length ?? 0) === 0,
    limitsVerified: false, checkoutVerified: false,
  };
}
