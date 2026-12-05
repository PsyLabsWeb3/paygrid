import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Address, Hex } from "viem";
import { recoverTypedDataAddress } from "viem";
import { digest, encrypt, decrypt } from "../x402/security.js";
import { approvalData, contentHash, priceCredits } from "./pricing.js";
import { BrifunaError, USDC, type Brand, type GenerationProvider, type IdentityGate, type Item,
  type Order, type OrderStore, type Proposal, type ProviderTask, type PurchasePayments } from "./types.js";

type Options = {
  acceptingPurchases?(): boolean;
  payTo: string; agentAddress: string; encryptionKey: string; model: string;
  proposals(brand: Brand, brief: string): Promise<Proposal[]>;
  references(brand: Brand): Promise<string[]>;
  archive?(order: Order, item: Item, url: string): Promise<string>;
  payments(order: Order): PurchasePayments;
  verifyApproval?(order: Order, signature: string): Promise<boolean>;
};
const fail = (status: number, code: string, message: string): never => { throw new BrifunaError(status, code, message); };
const clone = <T>(value: T): T => structuredClone(value);
export function publicOrder(order: Order) {
  const { approvalSignature, payment, grant, ownerId, leaseOwner, leaseUntil, ...safe } = order;
  return {
    ...safe, brand: { ...safe.brand, ownerId: undefined },
    items: safe.items.map(({ assetPath, ...item }) => ({ ...item, resultUrl: undefined })),
    payment: payment ? { state: payment.state, operationId: payment.operationId, txHash: payment.txHash } : null,
    self: grant ? { agentAddress: grant.agentAddress, agentId: grant.agentId, verifiedAtPurchase: true } : null,
    refundPendingAtomic: order.refundReceipt ? "0" :
      order.items.filter(i => i.state === "failed").reduce((n, i) => n + BigInt(i.refundableAtomic ?? "0"), 0n).toString(),
  };
}
export class Brifuna {
  constructor(readonly store: OrderStore, readonly provider: GenerationProvider, readonly identity: IdentityGate, readonly opts: Options) {}
  private active() {
    if (this.opts.acceptingPurchases && !this.opts.acceptingPurchases())
      fail(503, "BRIFUNA_DISABLED", "Las nuevas compras están temporalmente pausadas. Tus pedidos se conservan.");
  }
  async owned(id: string, owner: string) {
    const order = await this.store.get(id);
    if (!order || order.ownerId !== owner) return fail(404, "ORDER_NOT_FOUND", "Pedido no encontrado.");
    return order;
  }
  private async update(id: string, owner: string, fn: (order: Order) => void) {
    for (let n = 0; n < 5; n++) {
      const order = clone(await this.owned(id, owner)); const version = order.version;
      fn(order);
      try { return await this.store.save(order, version); }
      catch (e) { if (!(e instanceof BrifunaError && e.code === "VERSION_CONFLICT") || n === 4) throw e; }
    }
    return fail(409, "ORDER_BUSY", "El pedido está siendo actualizado.");
  }
  async create(owner: string, brief: string) {
    this.active();
    const brand = await this.store.brand(owner);
    if (!brand) return fail(409, "BRAND_REQUIRED", "Guarda tu marca antes de preparar un lote.");
    const proposals = await this.opts.proposals(brand, brief);
    if (proposals.length !== 3) return fail(503, "INVALID_PROPOSALS", "No se pudieron preparar las tres propuestas.");
    const now = new Date().toISOString();
    return this.store.create({ id: randomUUID(), ownerId: owner, brand, brief, proposals,
      state: "draft", items: [], version: 0, createdAt: now, updatedAt: now });
  }
  async edit(id: string, owner: string, proposals: Proposal[]) {
    return this.update(id, owner, order => {
      if (order.state !== "draft" && order.state !== "quoted") fail(409, "ORDER_LOCKED", "El contenido ya está aprobado.");
      order.proposals = proposals; order.state = "draft"; order.items = []; delete order.quote;
    });
  }
  private fresh(order: Order) {
    if (!order.quote || Date.parse(order.quote.expiresAt) <= Date.now())
      fail(409, "QUOTE_EXPIRED", "La cotización venció. Solicita una nueva.");
    if (contentHash(order) !== order.quote!.contentHash) fail(409, "CONTENT_CHANGED", "El contenido cambió.");
    return order.quote!;
  }
  private async unitCredits() {
    const models = await this.provider.catalog();
    const model = models.find(m => m.id === this.opts.model && m.type === "image");
    const credits = model?.pricing.tokens_per_image;
    if (!model?.aspect_ratios?.includes("1:1") || !model.params?.includes("reference_images") ||
      typeof credits !== "number" || !Number.isSafeInteger(credits) || credits <= 0)
      return fail(503, "MODEL_UNAVAILABLE", "No se pudo confirmar el modelo y su coste.");
    return credits;
  }
  async quote(id: string, owner: string, payer: string) {
    this.active();
    const order = clone(await this.owned(id, owner));
    if (order.payment || !["draft", "quoted", "approved", "authorized"].includes(order.state))
      return fail(409, "ORDER_LOCKED", "Este pedido ya tiene una compra en curso.");
    const [unit, balance] = await Promise.all([this.unitCredits(), this.provider.balance()]);
    order.quote = {
      id: randomUUID(), model: this.opts.model, aspectRatio: "1:1", credits: unit * 3,
      ...priceCredits(unit * 3), asset: USDC, payTo: this.opts.payTo, payer, agent: this.opts.agentAddress,
      contentHash: contentHash(order), nonce: "0x" + randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    };
    const perItem = BigInt(order.quote.totalAtomic) / 3n;
    order.items = order.proposals.map((p, i) => ({
      ...p, id: randomUUID(), state: "queued", credits: unit,
      refundableAtomic: (perItem + (i === 0 ? BigInt(order.quote!.totalAtomic) % 3n : 0n)).toString(),
    }));
    order.state = "quoted"; delete order.grant; delete order.approvalSignature;
    return this.store.reserve(order, order.version, balance);
  }
  async approve(id: string, owner: string, signature: string) {
    this.active();
    let order = await this.owned(id, owner); const quote = this.fresh(order);
    let valid = false;
    try {
      valid = this.opts.verifyApproval ? await this.opts.verifyApproval(order, signature) :
        (await recoverTypedDataAddress({ ...approvalData(owner, id, quote), signature: signature as Hex }))
          .toLowerCase() === quote.payer.toLowerCase();
    } catch {}
    if (!valid) return fail(403, "APPROVAL_INVALID", "La wallet pagadora debe aprobar esta cotización.");
    order = await this.update(id, owner, current => {
      if (current.state !== "quoted" || current.quote?.id !== quote.id)
        fail(409, "ORDER_CHANGED", "La cotización cambió.");
      this.fresh(current); current.state = "approved"; current.approvalSignature = signature;
    });
    return order;
  }
  private grantToken(order: Order) {
    const input = [order.id, order.quote!.id, order.quote!.contentHash, order.grant!.id, order.grant!.expiresAt].join(":");
    return createHmac("sha256", Buffer.from(this.opts.encryptionKey, "hex")).update("brifuna-purchase:" + input).digest("base64url");
  }
  async prepare(id: string, owner: string) {
    this.active();
    const order = await this.owned(id, owner); this.fresh(order);
    if (order.state === "authorized" && order.grant && Date.parse(order.grant.expiresAt) > Date.now())
      return { order, authorization: this.grantToken(order) };
    if (!["approved", "authorized"].includes(order.state)) return fail(409, "APPROVAL_REQUIRED", "Aprueba el lote primero.");
    const body = JSON.stringify({ orderId: id, quoteId: order.quote!.id, contentHash: order.quote!.contentHash,
      payer: order.quote!.payer, nonce: randomUUID() });
    const path = "/api/brifuna/gateway/authorize";
    const headers = await this.identity.sign(path, body);
    return this.authorize(body, headers);
  }
  async authorize(rawBody: string, headers: Record<string, string | undefined>) {
    this.active();
    // This gate also protects external agent requests. Verify the exact raw body before serving.
    const identity = await this.identity.verify("/api/brifuna/gateway/authorize", rawBody, headers);
    const replay = digest({ signature: headers["x-self-agent-signature"], timestamp: headers["x-self-agent-timestamp"] });
    if (!await this.store.consumeReplay(replay, new Date(Date.now() + 120_000).toISOString()))
      return fail(403, "SELF_REPLAY", "La firma Self ya fue utilizada.");
    let input: { orderId: string; quoteId: string; contentHash: string; payer: string };
    try { input = JSON.parse(rawBody); } catch { return fail(400, "INVALID_JSON", "Solicitud no válida."); }
    if (typeof input?.orderId !== "string") return fail(400, "INVALID_REQUEST", "Falta el pedido.");
    const order = await this.store.get(input.orderId);
    if (!order) return fail(404, "ORDER_NOT_FOUND", "Pedido no encontrado.");
    const q = this.fresh(order);
    if (identity.agentAddress.toLowerCase() !== q.agent.toLowerCase() ||
      input.quoteId !== q.id || input.contentHash !== q.contentHash || input.payer !== q.payer)
      return fail(403, "AGENT_NOT_AUTHORIZED", "Este agente no está autorizado para esta compra.");
    const saved = await this.update(order.id, order.ownerId, current => {
      this.fresh(current);
      if (!current.approvalSignature || !["approved", "authorized"].includes(current.state) || current.quote?.id !== q.id)
        fail(409, "APPROVAL_REQUIRED", "La autorización necesita una aprobación vigente.");
      const expiry = Math.min(Date.now() + 120_000, Date.parse(q.expiresAt),
        identity.expiresAt ? Date.parse(identity.expiresAt) : Infinity);
      if (expiry <= Date.now()) fail(403, "SELF_EXPIRED", "La prueba Self ha vencido.");
      current.grant = { id: randomUUID(), agentAddress: identity.agentAddress, agentId: identity.agentId,
        expiresAt: new Date(expiry).toISOString() }; current.state = "authorized";
    });
    return { order: saved, authorization: this.grantToken(saved) };
  }
  async purchase(id: string, owner: string, key: string, token: string, header?: string) {
    let order = await this.owned(id, owner);
    if (order.payment) {
      if (key !== order.payment.key) return fail(409, "IDEMPOTENCY_CONFLICT", "Conserva la clave del pedido original.");
      return { order };
    }
    this.active();
    const q = this.fresh(order);
    if (order.state !== "authorized" || !order.grant || Date.parse(order.grant.expiresAt) <= Date.now())
      return fail(403, "SELF_REQUIRED", "El agente debe autorizar esta compra con Self.");
    const expected = Buffer.from(this.grantToken(order)), actual = Buffer.from(token);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      return fail(403, "PURCHASE_AUTH_INVALID", "La autorización de compra no es válida.");
    if (!/^[a-zA-Z0-9_-]{16,128}$/.test(key)) return fail(400, "INVALID_IDEMPOTENCY_KEY", "Falta la clave del pedido.");
    const payments = this.opts.payments(order);
    if (!header) return { order, required: await payments.requirements() };
    const auth = await payments.verify(header);
    const [unit, balance] = await Promise.all([this.unitCredits(), this.provider.balance()]);
    if (unit * 3 !== q.credits) return fail(409, "PROVIDER_PRICE_CHANGED", "El coste cambió. Solicita una cotización nueva.");
    order = clone(order);
    order.state = "payment_pending";
    order.payment = { key, authorizationKey: auth.key, hash: auth.hash,
      ciphertext: encrypt({ header }, this.opts.encryptionKey), state: "pending" };
    try { order = await this.store.reserve(order, order.version, balance); }
    catch (e) {
      if (e instanceof BrifunaError && e.code === "VERSION_CONFLICT") {
        const current = await this.owned(id, owner);
        if (current.payment?.key === key) return { order: current };
      }
      throw e;
    }
    return { order }; // Durable acceptance; the worker settles the saved authorization.
  }
  async cancel(id: string, owner: string) {
    return this.update(id, owner, order => {
      if (order.payment) fail(409, "PAYMENT_IN_PROGRESS", "El pago debe conciliarse antes de cancelar.");
      order.state = "cancelled"; delete order.grant;
    });
  }
  async process(id: string) {
    let order = await this.store.get(id);
    if (order && ["partial", "failed"].includes(order.state) && order.payment?.state === "settled" && !order.refundRecorded) {
      await this.store.refund(order); order.refundRecorded = true;
      await this.store.save(order, order.version); return;
    }
    if (!order || !["payment_pending", "generating"].includes(order.state)) return;
    if (order.leaseUntil && Date.parse(order.leaseUntil) > Date.now()) return;
    order = clone(order);
    const lease = randomUUID();
    order.leaseOwner = lease; order.leaseUntil = new Date(Date.now() + 180_000).toISOString();
    try { order = await this.store.save(order, order.version); }
    catch (e) { if (e instanceof BrifunaError && e.code === "VERSION_CONFLICT") return; throw e; }
    const save = async () => {
      order!.leaseUntil = new Date(Date.now() + 180_000).toISOString();
      order = await this.store.save(order!, order!.version);
    };
    try {
      if (order.payment?.state !== "settled") {
        const saved = decrypt<{ header: string }>(order.payment!.ciphertext, this.opts.encryptionKey);
        const payment = await this.opts.payments(order).receive(saved.header);
        order.payment = { ...order.payment!, state: payment.state, operationId: payment.id, txHash: payment.txHash };
        if (payment.state === "settled") order.state = "generating";
        else if (payment.state === "failed") { order.state = "failed"; order.error = "PAYMENT_FAILED"; order.refundRecorded = true; }
        await save();
        if (order.payment?.state !== "settled") return;
      }
      const references = await this.opts.references(order.brand);
      for (let index = 0; index < order.items.length; index++) {
        let item = order.items[index];
        if (item.state === "submitting") { item.state = "unknown"; item.error = "PROVIDER_SUBMISSION_UNKNOWN"; await save(); continue; }
        if (item.state === "queued") {
          item.state = "submitting"; item.submittedAt = new Date().toISOString(); await save();
          // save() replaces the document. Always take the item from the latest version.
          item = order.items[index];
          try {
            const task = await this.provider.create({ model: order.quote!.model, prompt: item.prompt,
              aspect_ratio: order.quote!.aspectRatio, reference_images: references });
            this.applyTask(item, task);
          } catch (e) {
            item.state = e instanceof BrifunaError && e.code === "PROVIDER_BUSY" ? "queued" :
              e instanceof BrifunaError && e.code === "PROVIDER_REJECTED" ? "failed" : "unknown";
            item.error = item.state === "unknown" ? "PROVIDER_SUBMISSION_UNKNOWN" : "GENERATION_FAILED";
          }
          await save();
        } else if (item.state === "processing" && item.taskId) {
          try { this.applyTask(item, await this.provider.task(item.taskId)); await save(); }
          catch { /* Keep the task ID and retry the read on the next worker pass. */ }
        }
      }
      if (this.opts.archive) {
        for (let index = 0; index < order.items.length; index++) {
          const item = order.items[index];
          if (item.state === "completed" && item.resultUrl && !item.assetPath) {
            try { item.assetPath = await this.opts.archive(order, item, item.resultUrl); await save(); }
            catch { /* Retain the completed task and retry only its download. */ }
          }
        }
      }
      const completed = order.items.filter(i => i.state === "completed").length;
      const failed = order.items.filter(i => i.state === "failed").length;
      const archived = !this.opts.archive || order.items.every(i => i.state !== "completed" || !!i.assetPath);
      if (completed + failed === 3 && archived) order.state = completed === 3 ? "completed" : completed ? "partial" : "failed";
      await save();
      await this.store.refund(order);
      if (["partial", "failed"].includes(order.state)) { order.refundRecorded = true; await save(); }
    } finally {
      // Release only our own still-current lease. A lost lease never overwrites newer work.
      const latest = await this.store.get(id);
      if (latest?.leaseOwner === lease) {
        latest.leaseUntil = new Date(0).toISOString();
        try { await this.store.save(latest, latest.version); } catch {}
      }
    }
  }
  private applyTask(item: Item, task: ProviderTask) {
    delete item.error;
    item.taskId = task.id;
    if (task.status === "completed" && task.result?.url) { item.state = "completed"; item.resultUrl = task.result.url; }
    else if (task.status === "failed") { item.state = "failed"; item.error = "GENERATION_FAILED"; }
    else item.state = "processing";
  }
}
