import type { SupabaseClient } from "@supabase/supabase-js";
import { BrifunaError, type Brand, type Order, type OrderStore } from "./types.js";
export class SupabaseOrders implements OrderStore {
  constructor(readonly db: SupabaseClient) {}
  private check(error: { message: string } | null) {
    if (!error) return;
    for (const code of ["VERSION_CONFLICT", "INSUFFICIENT_CREDITS", "REPLAY", "IMMUTABLE_ORDER"])
      if (error.message.includes(code)) throw new BrifunaError(409, code, "La operación cambió; actualiza el pedido.");
    throw new BrifunaError(503, "BRIFUNA_STORAGE_UNAVAILABLE", "El servicio de pedidos no está disponible.");
  }
  async brand(owner: string) {
    const { data, error } = await this.db.from("brifuna_brands").select("document").eq("owner_id", owner).maybeSingle();
    this.check(error); return data?.document as Brand ?? null;
  }
  async saveBrand(brand: Brand) {
    const { data, error } = await this.db.from("brifuna_brands").upsert({
      owner_id: brand.ownerId, document: brand,
    }, { onConflict: "owner_id" }).select("document").single();
    this.check(error); return data!.document as Brand;
  }
  async create(order: Order) {
    const { error } = await this.db.from("brifuna_orders").insert({
      id: order.id, owner_id: order.ownerId, document: order, version: 0,
    }); this.check(error); return order;
  }
  async get(id: string) {
    const { data, error } = await this.db.from("brifuna_orders").select("document").eq("id", id).maybeSingle();
    this.check(error); return data?.document as Order ?? null;
  }
  async list(owner: string) {
    const { data, error } = await this.db.from("brifuna_orders").select("document").eq("owner_id", owner).order("created_at", { ascending: false }).limit(30);
    this.check(error); return (data ?? []).map(row => row.document as Order);
  }
  private async write(order: Order, version: number, balance: number | null) {
    const { data, error } = await this.db.rpc("brifuna_save_order", {
      p_id: order.id, p_version: version, p_document: order, p_balance: balance,
    }); this.check(error); return data as Order;
  }
  save(order: Order, version: number) { return this.write(order, version, null); }
  reserve(order: Order, version: number, balance: number) { return this.write(order, version, balance); }
  async recoverable() {
    const { data, error } = await this.db.from("brifuna_orders").select("document")
      .in("document->>state", ["payment_pending", "generating", "partial", "failed"])
      .or("document->>refundRecorded.is.null,document->>refundRecorded.eq.false").order("updated_at").limit(30);
    this.check(error); return (data ?? []).map(row => row.document as Order);
  }
  async consumeReplay(hash: string, expiresAt: string) {
    const { error } = await this.db.from("brifuna_replays").insert({ hash, expires_at: expiresAt });
    if (error?.code === "23505") return false;
    this.check(error); return true;
  }
  async refund(order: Order) {
    if (!["partial", "failed"].includes(order.state)) return;
    const failed = order.items.filter(item => item.state === "failed");
    if (!failed.length || order.payment?.state !== "settled") return;
    const amount = failed.reduce((sum, item) => sum + BigInt(item.refundableAtomic ?? "0"), 0n);
    if (!amount) return;
    const { error } = await this.db.from("brifuna_refunds").upsert({
      order_id: order.id, payer: order.quote!.payer, amount_atomic: amount.toString(),
      asset: order.quote!.asset, reason: "GENERATION_FAILED",
    }, { onConflict: "order_id", ignoreDuplicates: true });
    this.check(error);
  }
  async health() {
    const { error } = await this.db.from("brifuna_orders").select("id").limit(1); this.check(error);
  }
}
