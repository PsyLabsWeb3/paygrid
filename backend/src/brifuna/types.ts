import type { PaymentRequired } from "@x402/core/types";
export const USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C" as const;
export const SELF_REGISTRY = "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944" as const;
export type Brand = {
  id: string; ownerId: string; name: string; description: string;
  audience: string; tone: string; colors: string[]; references: string[];
};
export type Proposal = { title: string; prompt: string; caption: string };
export type Quote = {
  id: string; model: string; aspectRatio: "1:1"; credits: number;
  baseAtomic: string; feeAtomic: string; totalAtomic: string;
  asset: typeof USDC; payTo: string; payer: string; agent: string;
  contentHash: string; nonce: string; expiresAt: string;
};
export type PurchaseGrant = { id: string; agentAddress: string; agentId: string; expiresAt: string };
export type Item = Proposal & {
  id: string; state: "queued" | "submitting" | "processing" | "completed" | "failed" | "unknown";
  taskId?: string; resultUrl?: string; assetPath?: string; error?: string; submittedAt?: string;
  credits: number; refundableAtomic?: string;
};
export type Order = {
  id: string; ownerId: string; brand: Brand; brief: string; proposals: Proposal[];
  state: "draft" | "quoted" | "approved" | "authorized" | "payment_pending" | "generating" | "completed" | "partial" | "failed" | "cancelled";
  quote?: Quote; approvalSignature?: string; grant?: PurchaseGrant;
  payment?: {
    key: string; authorizationKey: string; hash: string; ciphertext: string;
    operationId?: string; state: "pending" | "settled" | "failed" | "unknown"; txHash?: string;
  };
  items: Item[]; error?: string; createdAt: string; updatedAt: string;
  version: number; leaseOwner?: string; leaseUntil?: string; refundRecorded?: boolean;
  refundReceipt?: { amountAtomic: string; txHash: string };
};
export type ProviderTask = {
  id: string; status: "queued" | "processing" | "completed" | "failed";
  result?: { url?: string }; error?: unknown;
  tokens?: { estimated?: number; charged?: number; refunded?: boolean };
  model?: string; prompt?: string; created_at?: string;
};
export interface GenerationProvider {
  catalog(): Promise<{ id: string; type: string; pricing: Record<string, unknown>; params?: string[]; aspect_ratios?: string[] }[]>;
  balance(): Promise<number>;
  create(input: { model: string; prompt: string; aspect_ratio: string; reference_images: string[] }): Promise<ProviderTask>;
  task(id: string): Promise<ProviderTask>;
}
export interface OrderStore {
  brand(owner: string): Promise<Brand | null>;
  saveBrand(brand: Brand): Promise<Brand>;
  create(order: Order): Promise<Order>;
  get(id: string): Promise<Order | null>;
  list(owner: string): Promise<Order[]>;
  save(order: Order, expectedVersion: number): Promise<Order>;
  reserve(order: Order, expectedVersion: number, providerBalance: number): Promise<Order>;
  recoverable(): Promise<Order[]>;
  consumeReplay(hash: string, expiresAt: string): Promise<boolean>;
  refund(order: Order): Promise<void>;
  health(): Promise<void>;
}
export type SelfIdentity = { agentAddress: string; agentId: string; expiresAt?: string };
export interface IdentityGate {
  sign(path: string, body: string): Promise<Record<string, string>>;
  verify(path: string, body: string, headers: Record<string, string | undefined>): Promise<SelfIdentity>;
}
export interface PurchasePayments {
  requirements(): Promise<PaymentRequired>;
  verify(header: string): Promise<{ key: string; hash: string; payer: string }>;
  receive(header: string): Promise<{ id: string; state: "pending" | "unknown" | "failed" | "settled"; txHash?: string }>;
}
export class BrifunaError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
