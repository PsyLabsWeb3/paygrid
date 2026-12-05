import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import { z, ZodError } from "zod";
import type { Env } from "../config/env.js";
import { getSupabase } from "../db/supabase.js";
import { verifyBrifunaAccessToken } from "../brifuna/auth.js";
import { digest } from "../x402/security.js";
import { X402Error } from "../x402/types.js";
import { getBrifuna, missingConfiguration, proposalSchema, signedReferences } from "../brifuna/runtime.js";
import { Brifuna, publicOrder } from "../brifuna/service.js";
import { approvalData } from "../brifuna/pricing.js";
import { presentOrder } from "../brifuna/assets.js";
import { BrifunaError, type Brand } from "../brifuna/types.js";

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const brandSchema = z.object({
  name: z.string().trim().min(2).max(100), description: z.string().trim().min(10).max(1500),
  audience: z.string().trim().min(2).max(400), tone: z.string().trim().min(2).max(200),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(5),
  references: z.array(z.string().max(300)).max(4).default([]),
});
export function brifunaRoutes(env: Env, injected?: Brifuna, auth?: (token: string) => Promise<string>) {
  const app = new Hono<{ Variables: { owner: string } }>();
  const service = () => injected ?? getBrifuna(env);
  app.use("*", async (c, next) => { c.header("Cache-Control", "private, no-store"); await next(); });
  app.use("*", bodyLimit({ maxSize: 6 * 1024 * 1024, onError: c => c.json({ error: { code: "BODY_TOO_LARGE", message: "Archivo demasiado grande." } }, 413) }));
  app.onError((error, c) => {
    if (error instanceof BrifunaError || error instanceof X402Error)
      return c.json({ error: { code: error.code, message: error.message } }, error.status as 400);
    if (error instanceof ZodError) return c.json({ error: { code: "VALIDATION_ERROR", message: "Revisa los campos del formulario." } }, 400);
    return c.json({ error: { code: "BRIFUNA_UNAVAILABLE", message: "No se pudo completar la operación. Tu pedido se conserva." } }, 503);
  });
  app.get("/capabilities", c => c.json({
    enabled: env.BRIFUNA_ENABLED === "true", configured: missingConfiguration(env).length === 0,
    chainId: 42220, currency: "USDC", batchSize: 3, feeBps: 50, paymentMode: "privy",
    altana: { enabled: false, status: "compatibility_pending" },
  }));
  app.post("/gateway/authorize", async c => {
    if (Number(c.req.header("Content-Length") ?? 0) > 16384) throw new BrifunaError(413, "BODY_TOO_LARGE", "Solicitud demasiado grande.");
    const body = await c.req.text();
    if (Buffer.byteLength(body) > 16384) throw new BrifunaError(413, "BODY_TOO_LARGE", "Solicitud demasiado grande.");
    const result = await service().authorize(body, {
      "x-self-agent-signature": c.req.header("x-self-agent-signature"),
      "x-self-agent-timestamp": c.req.header("x-self-agent-timestamp"),
    });
    return c.json({ order: publicOrder(result.order), authorization: result.authorization });
  });
  app.use("*", async (c, next) => {
    const token = c.req.header("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) throw new BrifunaError(401, "AUTH_REQUIRED", "Inicia sesión para continuar.");
    let owner: string;
    try { owner = auth ? await auth(token) : (await verifyBrifunaAccessToken(env, token)).user_id; }
    catch { throw new BrifunaError(401, "AUTH_INVALID", "Tu sesión venció. Vuelve a entrar."); }
    c.set("owner", owner);
    await next();
  });
  app.get("/brand", async c => {
    const brand = await service().store.brand(c.get("owner"));
    return c.json({ brand, previews: brand && !injected ? await signedReferences(env, brand) : [] });
  });
  app.post("/brand", async c => {
    const owner = c.get("owner"), input = brandSchema.parse(await c.req.json());
    const prefix = digest(owner).slice(0, 32) + "/";
    if (input.references.some(path => !path.startsWith(prefix) || !/^[a-f0-9]{32}\/[a-f0-9-]+\.(png|jpg|webp)$/.test(path)))
      throw new BrifunaError(403, "REFERENCE_NOT_OWNED", "Usa referencias subidas desde tu cuenta.");
    const existing = await service().store.brand(owner);
    const brand: Brand = { ...input, id: existing?.id ?? randomUUID(), ownerId: owner };
    return c.json({ brand: await service().store.saveBrand(brand) });
  });
  app.post("/references", async c => {
    service();
    const form = await c.req.formData(), file = form.get("file");
    if (!(file instanceof File) || file.size > 5 * 1024 * 1024 || file.size === 0)
      throw new BrifunaError(400, "INVALID_FILE", "Sube una imagen JPG, PNG o WebP de hasta 5 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const ext = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png" :
      bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? "jpg" :
      bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP" ? "webp" : null;
    if (!ext) throw new BrifunaError(400, "INVALID_IMAGE", "El archivo no es una imagen compatible.");
    const path = digest(c.get("owner")).slice(0,32) + "/" + digest(bytes.toString("base64")) + "-" + randomUUID() + "." + ext;
    const storage = getSupabase(env).storage.from("brifuna-references");
    const { error } = await storage.upload(path, bytes, { contentType: "image/" + (ext === "jpg" ? "jpeg" : ext), upsert: false });
    if (error) throw new BrifunaError(503, "UPLOAD_FAILED", "No se pudo guardar la referencia.");
    const { data } = await storage.createSignedUrl(path, 86400);
    return c.json({ path, previewUrl: data?.signedUrl });
  });
  app.get("/orders", async c => c.json({ orders: (await service().store.list(c.get("owner"))).map(publicOrder) }));
  app.post("/orders", async c => {
    const { brief } = z.object({ brief: z.string().trim().min(10).max(3000) }).parse(await c.req.json());
    return c.json({ order: publicOrder(await service().create(c.get("owner"), brief)) }, 201);
  });
  app.get("/orders/:id", async c => {
    const order = await service().owned(c.req.param("id"), c.get("owner"));
    return c.json({ order: injected ? publicOrder(order) : await presentOrder(env, order) });
  });
  app.post("/orders/:id/proposals", async c => {
    const { proposals } = z.object({ proposals: z.array(proposalSchema).length(3) }).parse(await c.req.json());
    return c.json({ order: publicOrder(await service().edit(c.req.param("id"), c.get("owner"), proposals)) });
  });
  app.post("/orders/:id/quote", async c => {
    const { payer } = z.object({ payer: address }).parse(await c.req.json());
    if (payer.toLowerCase() === env.BRIFUNA_PAY_TO?.toLowerCase())
      throw new BrifunaError(400, "SELF_PAYMENT", "La wallet de compra debe ser distinta de la de Brifuna.");
    const order = await service().quote(c.req.param("id"), c.get("owner"), payer);
    return c.json({ order: publicOrder(order), approval: approvalData(c.get("owner"), order.id, order.quote!) });
  });
  app.post("/orders/:id/approve", async c => {
    const { signature } = z.object({ signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) }).parse(await c.req.json());
    return c.json({ order: publicOrder(await service().approve(c.req.param("id"), c.get("owner"), signature)) });
  });
  app.post("/orders/:id/prepare", async c => {
    const result = await service().prepare(c.req.param("id"), c.get("owner"));
    return c.json({ order: publicOrder(result.order), authorization: result.authorization });
  });
  app.post("/orders/:id/purchase", async c => {
    const result = await service().purchase(c.req.param("id"), c.get("owner"),
      c.req.header("idempotency-key") ?? "", c.req.header("x-brifuna-authorization") ?? "",
      c.req.header("payment-signature"));
    if (result.required) {
      c.header("PAYMENT-REQUIRED", encodePaymentRequiredHeader(result.required));
      return c.json(result.required, 402);
    }
    c.header("Retry-After", "5");
    return c.json({ order: publicOrder(result.order) }, result.order.payment?.state === "settled" ? 200 : 202);
  });
  app.post("/orders/:id/cancel", async c => c.json({ order: publicOrder(await service().cancel(c.req.param("id"), c.get("owner"))) }));
  return app;
}
