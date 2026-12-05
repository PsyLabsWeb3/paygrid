import type { Env } from "../config/env.js";
import { getSupabase } from "../db/supabase.js";
import { config } from "../x402/config.js";
import { SafeTransport } from "../x402/transport.js";
import { digest } from "../x402/security.js";
import { BrifunaError, type Order, type Item } from "./types.js";
import { publicOrder } from "./service.js";

export async function archiveAsset(env: Env, order: Order, item: Item, url: string) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password || target.hash)
    throw new BrifunaError(503, "ASSET_INVALID", "El archivo necesita revisión.");
  // SafeTransport rejects private/reserved IPs, pins DNS and refuses redirects.
  const cfg = config({ ...env, X402_SELLER_ENABLED: "false", X402_PAYER_ENABLED: "false" });
  const response = await new SafeTransport({
    ...cfg, merchants: [{ origin: target.origin, paths: [target.pathname], methods: ["GET"], payTo: [] }],
  }).send({ url, method: "GET" });
  if (!response.ok) throw new Error("ASSET_DOWNLOAD_FAILED");
  const reader = response.body!.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      length += part.value.length;
      if (length > 15 * 1024 * 1024) throw new Error("ASSET_TOO_LARGE");
      chunks.push(part.value);
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const bytes = Buffer.concat(chunks);
  const ext = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png" :
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? "jpg" :
    bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP" ? "webp" : null;
  if (!ext) throw new Error("INVALID_ASSET_IMAGE");
  const path = digest(order.ownerId).slice(0,32) + "/" + order.id + "/" + item.id + "." + ext;
  const { error } = await getSupabase(env).storage.from("brifuna-assets").upload(path, bytes, {
    contentType: "image/" + (ext === "jpg" ? "jpeg" : ext), upsert: false,
  });
  if (error && error.message !== "The resource already exists" && !("statusCode" in error && String(error.statusCode) === "409"))
    throw new Error("ASSET_ARCHIVE_FAILED");
  return path;
}
export async function presentOrder(env: Env, order: Order) {
  const result = publicOrder(order);
  for (let i = 0; i < order.items.length; i++) {
    const item = order.items[i];
    if (!item.assetPath) continue;
    const storage = getSupabase(env).storage.from("brifuna-assets");
    const [preview, download] = await Promise.all([
      storage.createSignedUrl(item.assetPath, 3600),
      storage.createSignedUrl(item.assetPath, 3600, { download: "brifuna-" + order.id.slice(0,8) + "-" + (i+1) + "." + item.assetPath.split(".").pop() }),
    ]);
    Object.assign(result.items[i], { previewUrl: preview.data?.signedUrl, downloadUrl: download.data?.signedUrl });
  }
  return result;
}
