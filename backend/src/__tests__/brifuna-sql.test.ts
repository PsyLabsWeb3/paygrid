import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
test("Brifuna SQL enforces shared credit reservations, immutable payments and compare-and-swap",async()=>{
  const db=new PGlite();
  try{
    await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);");
    await db.exec(readFileSync(new URL("../../supabase/migrations/20261205000017_brifuna.sql",import.meta.url),"utf8"));
    const make=()=>({id:randomUUID(),ownerId:"customer",state:"draft",items:[],version:0,
      quote:{credits:15,expiresAt:new Date(Date.now()+600_000).toISOString()}});
    const a=make(),b=make();
    for(const o of [a,b])await db.query("INSERT INTO brifuna_orders(id,owner_id,document) VALUES($1,$2,$3)",[o.id,o.ownerId,JSON.stringify(o)]);
    const save=async(o:Record<string,unknown>,version:number,balance:number|null)=>{
      const q=await db.query<{doc:Record<string,unknown>}>("SELECT brifuna_save_order($1,$2,$3,$4) doc",[o.id,version,JSON.stringify(o),balance]);
      return q.rows[0].doc;
    };
    const quoted=await save({...a,state:"quoted"},0,15);
    await assert.rejects(save({...b,state:"quoted"},0,15),/INSUFFICIENT_CREDITS/);
    await assert.rejects(save({...quoted,state:"approved"},0,null),/VERSION_CONFLICT/);
    const accepted=await save({...quoted,state:"payment_pending",payment:{authorizationKey:"nonce-a",ciphertext:"secret"},
      items:[{credits:5,state:"queued"},{credits:5,state:"queued"},{credits:5,state:"queued"}]},1,15);
    await assert.rejects(save({...accepted,quote:{credits:99}},2,null),/IMMUTABLE_ORDER/);
    await assert.rejects(save({...b,state:"quoted"},0,15),/INSUFFICIENT_CREDITS/);
    await assert.rejects(save({...accepted,ownerId:"other"},2,null),/IMMUTABLE_ORDER/);
    const permissions=await db.query<{allowed:boolean}>("SELECT has_table_privilege('anon','brifuna_orders','SELECT') AS allowed");
    assert.equal(permissions.rows[0].allowed,false);
  }finally{await db.close();}
});
