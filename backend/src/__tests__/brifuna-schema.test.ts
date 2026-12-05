import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { applyBrifunaSchema, inspectBrifunaSchema, type SchemaQueries, type SchemaDatabase } from "../brifuna/schema.js";

const migration = readFileSync(new URL("../../supabase/migrations/20261205000017_brifuna.sql", import.meta.url), "utf8");
function queries(client: PGlite | Transaction): SchemaQueries {
  return { async query<T extends Record<string, unknown>>(text: string, values: string[] = []) {
    return values.length ? (await client.query<T>(text, values)).rows :
      ((await client.exec(text)).at(-1)?.rows ?? []) as T[];
  } };
}
async function setup() {
  const client = new PGlite();
  await client.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,
      file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE public.x402_operations(id text PRIMARY KEY);
    INSERT INTO public.x402_operations VALUES('existing-payment');`);
  const db: SchemaDatabase = { ...queries(client), async transaction(action) {
    await client.transaction(async tx => { await action(queries(tx)); });
  } };
  return { client, db };
}

test("schema inspection is read-only and the dedicated migration applies just once", async () => {
  const { client, db } = await setup();
  try {
    const before = await inspectBrifunaSchema(db);
    assert.equal(before.ready, false);
    assert.equal(before.recorded, false);
    assert.equal((await db.query("SELECT to_regclass('public.schema_migrations') AS name"))[0].name, null);
    const first = await applyBrifunaSchema(db, migration);
    assert.equal(first.ready, true);
    assert.equal(first.applied, true);
    assert.equal((await applyBrifunaSchema(db, migration)).applied, false);
    assert.equal((await db.query("SELECT id FROM public.x402_operations"))[0].id, "existing-payment");
    assert.equal((await db.query("SELECT count(*)::int AS count FROM public.schema_migrations"))[0].count, 1);
  } finally { await client.close(); }
});

test("a failed migration rolls back all its tables and migration bookkeeping", async () => {
  const { client, db } = await setup();
  try {
    await assert.rejects(applyBrifunaSchema(db, migration + "\nSELECT brifuna_intentional_missing_function();"));
    const after = await inspectBrifunaSchema(db);
    assert.equal(after.recorded, false);
    assert.equal(after.checks.brands, false);
    assert.equal(after.checks.orders, false);
    assert.equal(after.checks.privateBuckets, false);
    assert.equal((await db.query("SELECT to_regclass('public.schema_migrations') AS name"))[0].name, null);
    assert.equal((await db.query("SELECT id FROM public.x402_operations"))[0].id, "existing-payment");
  } finally { await client.close(); }
});

test("an existing public bucket prevents the migration from being committed as ready", async () => {
  const { client, db } = await setup();
  try {
    await client.exec("INSERT INTO storage.buckets(id,name,public) VALUES('brifuna-references','brifuna-references',true)");
    await assert.rejects(applyBrifunaSchema(db, migration), /SCHEMA_INCOMPLETE/);
    const after = await inspectBrifunaSchema(db);
    assert.equal(after.recorded, false);
    assert.equal(after.checks.orders, false);
    const buckets = await db.query("SELECT id,public FROM storage.buckets");
    assert.deepEqual(buckets, [{ id: "brifuna-references", public: true }]);
  } finally { await client.close(); }
});
