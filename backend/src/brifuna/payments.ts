import { decodePaymentSignatureHeader } from "@x402/core/http";
import { validatePaymentPayload } from "@x402/core/schemas";
import type { PaymentPayload } from "@x402/core/types";
import type { Env } from "../config/env.js";
import { getSupabase } from "../db/supabase.js";
import { config, TOKENS, type Config } from "../x402/config.js";
import { CeloProtocol } from "../x402/protocol.js";
import { Payments } from "../x402/service.js";
import { SupabaseStore } from "../x402/store.js";
import { SafeTransport } from "../x402/transport.js";
import { authorization, sameTerms } from "../x402/security.js";
import { BrifunaError, type Order, type PurchasePayments } from "./types.js";

export function orderPayments(env: Env, order: Order): PurchasePayments {
  const q = order.quote!;
  const base = config({ ...env, X402_PAYER_ENABLED: "false", X402_SELLER_ENABLED: "false" });
  const cfg: Config = {
    ...base, seller: true, payer: false, payerKey: undefined, payerAddress: undefined,
    apiKey: env.BRIFUNA_X402_API_KEY ?? env.X402_API_KEY,
    payTo: q.payTo as Config["payTo"], publicApiUrl: env.BRIFUNA_PUBLIC_API_URL ?? base.publicApiUrl,
    // Existing x402 reconciliation keeps using the established ledger encryption key.
    sellerAllowedPayers: [q.payer], encryptionKey: env.X402_ENCRYPTION_KEY,
    resourcePath: "/api/brifuna/orders/" + order.id + "/purchase", resourceMethod: "POST",
    resourceDescription: "Brifuna: lote aprobado de tres imágenes con textos",
    resourceBody: { orderId: order.id, quoteId: q.id, contentHash: q.contentHash },
    assets: [{ ...TOKENS.USDC, token: "USDC", price: q.totalAtomic }],
  };
  const protocol = new CeloProtocol(cfg);
  const payments = new Payments(cfg, new SupabaseStore(getSupabase(env)), protocol, new SafeTransport(cfg));
  return {
    requirements: () => protocol.requirements(),
    async verify(header) {
      if (header.length > 65536) throw new BrifunaError(400, "INVALID_PAYMENT", "Firma de pago demasiado grande.");
      let payload: PaymentPayload;
      try { payload = validatePaymentPayload(decodePaymentSignatureHeader(header)) as PaymentPayload; }
      catch { throw new BrifunaError(402, "INVALID_PAYMENT", "La firma de pago no es válida."); }
      const required = await protocol.requirements();
      if (payload.x402Version !== 2 || payload.resource?.url !== required.resource?.url ||
          !required.accepts.some(r => sameTerms(r, payload.accepted)))
        throw new BrifunaError(402, "PAYMENT_TERMS_MISMATCH", "El pago no corresponde a esta cotización.");
      const auth = authorization(payload);
      const now = Math.floor(Date.now() / 1000);
      if (auth.payer.toLowerCase() !== q.payer.toLowerCase() || auth.expiry <= now || auth.expiry > now + 125)
        throw new BrifunaError(402, "PAYMENT_PAYER_MISMATCH", "El pagador o la vigencia del pago no coincide.");
      await protocol.verify(payload, payload.accepted);
      return { key: auth.key, hash: auth.hash, payer: auth.payer };
    },
    async receive(header) {
      const op = await payments.receive(header);
      if (!op) throw new BrifunaError(402, "PAYMENT_REQUIRED", "Falta la firma del pago.");
      return { id: op.id, state: op.state, txHash: op.receipt?.transaction };
    },
  };
}
