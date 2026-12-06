import { randomUUID } from "node:crypto";
import type { IdentityGate } from "./types.js";

/** Exercise the production gate without authorizing an order or sending a transaction. */
export async function checkSelfSignature(identity: IdentityGate) {
  const path = "/api/brifuna/preflight";
  const body = JSON.stringify({ purpose: "brifuna-preflight", nonce: randomUUID() });
  const headers = await identity.sign(path, body);
  return identity.verify(path, body, headers);
}
