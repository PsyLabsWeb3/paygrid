import { loadEnv } from "./config/env.js";
import { getBrifuna } from "./brifuna/runtime.js";
const env = loadEnv(), service = getBrifuna(env);
let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });
while (!stopping) {
  try {
    for (const order of await service.store.recoverable()) {
      if (stopping) break;
      try { await service.process(order.id); }
      catch { console.error(JSON.stringify({ event: "brifuna_order_recovery_pending", orderId: order.id })); }
    }
  } catch { console.error(JSON.stringify({ event: "brifuna_worker_unavailable" })); }
  if (!stopping) await new Promise(resolve => setTimeout(resolve, 5000));
}
