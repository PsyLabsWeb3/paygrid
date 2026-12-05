import { loadEnv } from "./config/env.js";
import { getBrifuna } from "./brifuna/runtime.js";
import { getSupabase } from "./db/supabase.js";
import { createPublicClient, decodeEventLog, erc20Abi, http, type Hex } from "viem";
import { celo } from "viem/chains";
import { USDC } from "./brifuna/types.js";

/** Local operator CLI. It never signs or broadcasts a transaction. */
async function main() {
  const [command, orderId, itemOrHash, taskId] = process.argv.slice(2);
  if (!["reconcile-task","confirm-refund"].includes(command) || !/^[0-9a-f-]{36}$/i.test(orderId ?? ""))
    throw new Error("USAGE");
  const env = loadEnv(), service = getBrifuna(env), order = await service.store.get(orderId);
  if (!order) throw new Error("ORDER_NOT_FOUND");
  if (command === "reconcile-task") {
    const item = order.items.find(i=>i.id===itemOrHash);
    if (!item || !["unknown","submitting"].includes(item.state) || !taskId ||
      order.leaseUntil && Date.parse(order.leaseUntil)>Date.now()) throw new Error("TASK_NOT_RECONCILABLE");
    const task = await service.provider.task(taskId);
    const created=Date.parse(task.created_at??""), submitted=Date.parse(item.submittedAt??"");
    if (task.model !== order.quote?.model || task.prompt !== item.prompt ||
      !Number.isFinite(created) || !Number.isFinite(submitted) || created<submitted-60_000 || created>Date.now()+60_000)
      throw new Error("PROVIDER_TASK_MISMATCH");
    item.taskId = task.id; item.state = "processing"; delete item.error;
    await service.store.save(order, order.version);
    console.log(JSON.stringify({ orderId, itemId: item.id, taskId: task.id, state: "linked", sendsTransactions: false }));
    return;
  }
  if (!/^0x[0-9a-f]{64}$/i.test(itemOrHash ?? "")) throw new Error("INVALID_TRANSACTION_HASH");
  const db = getSupabase(env);
  const { data: refund, error } = await db.from("brifuna_refunds").select("*").eq("order_id", orderId).single();
  if (error || !refund || order.payment?.state !== "settled") throw new Error("REFUND_NOT_FOUND");
  if (refund.state === "confirmed") {
    if (refund.tx_hash?.toLowerCase()!==itemOrHash.toLowerCase()) throw new Error("REFUND_ALREADY_CONFIRMED");
    order.refundReceipt={amountAtomic:refund.amount_atomic,txHash:refund.tx_hash};
    await service.store.save(order,order.version);
    console.log(JSON.stringify({orderId,state:"confirmed",txHash:refund.tx_hash}));return;
  }
  const rpc=createPublicClient({chain:celo,transport:http(env.CELO_RPC_URL)});
  if (await rpc.getChainId()!==42220) throw new Error("CHAIN_MISMATCH");
  const receipt=await rpc.getTransactionReceipt({hash:itemOrHash as Hex});
  if(receipt.status!=="success")throw new Error("REFUND_NOT_CONFIRMED");
  const matched=receipt.logs.some(log=>{
    if(log.address.toLowerCase()!==USDC.toLowerCase())return false;
    try{
      const event=decodeEventLog({abi:erc20Abi,eventName:"Transfer",data:log.data,topics:log.topics});
      return event.args.from.toLowerCase()===order.quote!.payTo.toLowerCase() &&
        event.args.to.toLowerCase()===refund.payer.toLowerCase() && event.args.value===BigInt(refund.amount_atomic);
    }catch{return false;}
  });
  if(!matched)throw new Error("REFUND_TRANSFER_MISMATCH");
  const {data:updated,error:updateError}=await db.from("brifuna_refunds")
    .update({state:"confirmed",tx_hash:itemOrHash.toLowerCase()}).eq("order_id",orderId)
    .eq("state","pending").is("tx_hash",null).select("order_id").maybeSingle();
  if(updateError||!updated)throw new Error("REFUND_RECORD_CONFLICT");
  order.refundReceipt={amountAtomic:refund.amount_atomic,txHash:itemOrHash.toLowerCase()};
  await service.store.save(order,order.version);
  console.log(JSON.stringify({orderId,state:"confirmed",txHash:itemOrHash,sendsTransactions:false}));
}
main().catch(()=>{console.error("BRIFUNA_ADMIN_FAILED: check command, identifiers, task evidence or refund receipt. No transaction was sent.");process.exitCode=1;});
