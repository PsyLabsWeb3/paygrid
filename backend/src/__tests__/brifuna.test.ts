import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Brifuna, publicOrder } from "../brifuna/service.js";
import { approvalData, priceCredits } from "../brifuna/pricing.js";
import { BrifunaError, USDC, type GenerationProvider, type IdentityGate, type Proposal } from "../brifuna/types.js";
import { MemoryOrders } from "./helpers/brifuna-store.js";
import { brifunaRoutes } from "../routes/brifuna.js";
import type { Env } from "../config/env.js";
const account=privateKeyToAccount(generatePrivateKey()), agent=privateKeyToAccount(generatePrivateKey());
const payTo="0x0000000000000000000000000000000000000003", owner="did:privy:brifuna-test";
const proposals:Proposal[]=[0,1,2].map(i=>({title:"Idea "+i,prompt:"Square editorial photography of a local product "+i,caption:"Un texto aprobado "+i}));
async function setup(){
  const store=new MemoryOrders();
  await store.saveBrand({id:"brand-1",ownerId:owner,name:"Tierra",description:"Café de productores locales",audience:"Personas que disfrutan del café",tone:"Cercano",colors:["#334433"],references:[]});
  let creates=0, settles=0, rejectIdentity=false, dropProvider=false, failItem=false;
  const provider:GenerationProvider={
    catalog:async()=>[{id:"nano-banana-2",type:"image",params:["reference_images"],aspect_ratios:["1:1"],pricing:{tokens_per_image:5}}],
    balance:async()=>100,
    create:async()=>{creates++;if(dropProvider)throw new BrifunaError(503,"PROVIDER_SUBMISSION_UNKNOWN","Lost");
      if(failItem&&creates===2)return{id:"task-"+creates,status:"failed"};
      return{id:"task-"+creates,status:"queued"};},
    task:async id=>({id,status:"completed",result:{url:"https://assets.example/"+id+".png"}}),
  };
  const gate:IdentityGate={
    sign:async()=>({"x-self-agent-signature":generatePrivateKey(),"x-self-agent-timestamp":String(Date.now())}),
    verify:async(_path,_body,headers)=>{
      if(rejectIdentity||!headers["x-self-agent-signature"])throw new BrifunaError(403,"SELF_REJECTED","Unverified");
      return{agentAddress:agent.address,agentId:"172"};
    },
  };
  const service=new Brifuna(store,provider,gate,{
    payTo,agentAddress:agent.address,encryptionKey:"11".repeat(32),model:"nano-banana-2",
    proposals:async()=>structuredClone(proposals),references:async()=>[],
    payments:order=>({
      requirements:async()=>({x402Version:2,resource:{url:"https://api.example/api/brifuna/orders/"+order.id+"/purchase"},accepts:[{network:"eip155:42220",scheme:"exact",asset:USDC,
        payTo,amount:order.quote!.totalAtomic,maxTimeoutSeconds:120,extra:{}}]}),
      verify:async header=>({key:"authorization:"+header,hash:"hash:"+header,payer:account.address}),
      receive:async()=>{settles++;return{id:"payment-1",state:"settled",txHash:"0x"+"ab".repeat(32)};},
    }),
  });
  async function approved(){
    const o=await service.create(owner,"Presentar nuestro nuevo café local");
    const q=await service.quote(o.id,owner,account.address);
    const signature=await account.signTypedData(approvalData(owner,o.id,q.quote!));
    await service.approve(o.id,owner,signature);
    return service.prepare(o.id,owner);
  }
  return{service,store,provider,approved,counts:()=>({creates,settles}),rejectIdentity:()=>{rejectIdentity=true;},
    dropProvider:()=>{dropProvider=true;},failItem:()=>{failItem=true;}};
}
test("Brifuna charges provider cost plus exactly 0.5%, using integer USDC amounts",()=>{
  assert.deepEqual(priceCredits(15),{baseAtomic:"150000",feeAtomic:"750",totalAtomic:"150750"});
  assert.throws(()=>priceCredits(1.1));assert.throws(()=>priceCredits(0));
});
test("customer signature binds payer, order, quote and approved content",async()=>{
  const s=await setup(), o=await s.service.create(owner,"Una campaña de café local");
  const q=await s.service.quote(o.id,owner,account.address);
  const signature=await account.signTypedData(approvalData(owner,o.id,q.quote!));
  await s.service.edit(o.id,owner,proposals.map((p,i)=>i===0?{...p,caption:"Alterado"}:p));
  await s.service.quote(o.id,owner,account.address);
  await assert.rejects(s.service.approve(o.id,owner,signature),{code:"APPROVAL_INVALID"});
  assert.equal(s.counts().settles,0);
});
test("unverified agent is rejected before a payment challenge or settlement",async()=>{
  const s=await setup();s.rejectIdentity();
  await assert.rejects(s.approved(),{code:"SELF_REJECTED"});
  assert.equal(s.counts().settles,0);
  const app=brifunaRoutes({} as Env,s.service,async()=>owner);
  const response=await app.request("/gateway/authorize",{method:"POST",body:"{}"});
  assert.equal(response.status,403);
});
test("missing Self purchase grant blocks x402 before charging",async()=>{
  const s=await setup(), o=await s.service.create(owner,"Una campaña de café local");
  await s.service.quote(o.id,owner,account.address);
  await assert.rejects(s.service.purchase(o.id,owner,"brifuna-"+o.id,"","signed"),{code:"SELF_REQUIRED"});
  assert.equal(s.counts().settles,0);
});
test("concurrent accepted payment retries settle once and create exactly three tasks",async()=>{
  const s=await setup(), ready=await s.approved(),id=ready.order.id;
  const r=await Promise.all(Array.from({length:6},()=>s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"same-signature")));
  assert.equal(r.length,6);assert.equal(s.counts().settles,0);
  await Promise.all(Array.from({length:6},()=>s.service.process(id)));
  assert.deepEqual(s.counts(),{settles:1,creates:3});
  await s.service.process(id);
  assert.equal((await s.store.get(id))!.state,"completed");
  assert.equal(s.counts().creates,3);
  await assert.rejects(s.service.purchase(id,owner,"a-different-idempotency-key",ready.authorization,"new-signature"),{code:"IDEMPOTENCY_CONFLICT"});
});
test("accepted purchase survives process restart and later expiry of Self and quote",async()=>{
  const s=await setup(), ready=await s.approved(),id=ready.order.id;
  await s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"signed");
  const persisted=(await s.store.get(id))!;persisted.quote!.expiresAt=new Date(0).toISOString();persisted.grant!.expiresAt=new Date(0).toISOString();
  s.store.orders.set(id,persisted);s.rejectIdentity();
  const restarted=new Brifuna(s.store,s.provider,s.service.identity,s.service.opts);
  await restarted.process(id);await restarted.process(id);
  assert.equal((await s.store.get(id))!.state,"completed");assert.equal(s.counts().settles,1);
});
test("uncertain provider submissions are retained and never submitted again",async()=>{
  const s=await setup(),ready=await s.approved(),id=ready.order.id;s.dropProvider();
  await s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"signed");
  await s.service.process(id);await s.service.process(id);
  assert.equal(s.counts().creates,3);
  assert.equal((await s.store.get(id))!.items.filter(i=>i.state==="unknown").length,3);
  assert.equal(s.store.refunds.size,0);
});
test("partial delivery records one proportional refund including its commission",async()=>{
  const s=await setup(),ready=await s.approved(),id=ready.order.id;s.failItem();
  await s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"signed");
  await s.service.process(id);await s.service.process(id);await s.service.process(id);
  const final=(await s.store.get(id))!;
  assert.equal(final.state,"partial");assert.equal(s.store.refunds.get(id),"50250");assert.equal(s.store.refunds.size,1);
  const output=JSON.stringify(publicOrder(final));
  assert.ok(!output.includes("ciphertext"));assert.ok(!output.includes("approvalSignature"));
});
test("refund amount waits for all tasks so failures discovered later are included",async()=>{
  const s=await setup(),ready=await s.approved(),id=ready.order.id;s.failItem();
  s.provider.task=async taskId=>taskId==="task-1"?{id:taskId,status:"failed"}:
    {id:taskId,status:"completed",result:{url:"https://assets.example/"+taskId+".png"}};
  await s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"signed");
  await s.service.process(id);
  assert.equal(s.store.refunds.size,0);
  await s.service.process(id);
  assert.equal(s.store.refunds.get(id),"100500");
});
test("pausing new purchases retains delivery and access for paid orders",async()=>{
  const s=await setup(),ready=await s.approved(),id=ready.order.id;
  await s.service.purchase(id,owner,"brifuna-"+id,ready.authorization,"signed");
  const paused=new Brifuna(s.store,s.provider,s.service.identity,{...s.service.opts,acceptingPurchases:()=>false});
  await assert.rejects(paused.create(owner,"A new batch while paused"),{code:"BRIFUNA_DISABLED"});
  await paused.process(id);await paused.process(id);
  assert.equal((await paused.owned(id,owner)).state,"completed");
});
test("customers cannot read another customer's order",async()=>{
  const s=await setup(),o=await s.service.create(owner,"Una campaña de café local");
  const app=brifunaRoutes({} as Env,s.service,async()=>"someone-else");
  const res=await app.request("/orders/"+o.id,{headers:{Authorization:"Bearer test"}});
  assert.equal(res.status,404);
});
test("Self replay is persisted outside the verifier's process memory",async()=>{
  const s=await setup(),r=await s.approved();
  const body=JSON.stringify({orderId:r.order.id,quoteId:r.order.quote!.id,contentHash:r.order.quote!.contentHash,payer:account.address});
  const headers={"x-self-agent-signature":"same","x-self-agent-timestamp":String(Date.now())};
  await s.service.authorize(body,headers);
  await assert.rejects(s.service.authorize(body,headers),{code:"SELF_REPLAY"});
});
