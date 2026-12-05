import "dotenv/config";
import { readFile } from "node:fs/promises";
import postgres, { type Sql } from "postgres";
import { applyBrifunaSchema, inspectBrifunaSchema, BRIFUNA_MIGRATION,
  type SchemaQueries, type SchemaDatabase } from "./brifuna/schema.js";

const args = process.argv.slice(2);
const mode = args.length === 0 || args.length === 1 && args[0] === "--check" ? "check" :
  args.length === 1 && args[0] === "--apply" ? "apply" : "invalid";
const report: Record<string, unknown> = { mode, migration: BRIFUNA_MIGRATION, ready: false,
  applied: false, sendsTransactions: false, createsGenerations: false };
function queries(client: Pick<Sql, "unsafe">): SchemaQueries {
  return {
    async query<T extends Record<string, unknown>>(text: string, values: string[] = []) {
      return await client.unsafe(text, values) as unknown as T[];
    },
  };
}
async function main() {
  if (mode === "invalid") throw new Error("INVALID_ARGUMENTS");
  if (!process.env.DATABASE_URL) {
    report.missing = ["DATABASE_URL"];
    process.exitCode = 1;
    return;
  }
  const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, connect_timeout: 15,
    onnotice: () => {} });
  const db: SchemaDatabase = { ...queries(client), async transaction(action) {
    await client.begin(async tx => { await action(queries(tx)); });
  } };
  try {
    const result = mode === "apply" ? await applyBrifunaSchema(db,
      await readFile(new URL(`../supabase/migrations/${BRIFUNA_MIGRATION}.sql`, import.meta.url), "utf8")) :
      await inspectBrifunaSchema(db);
    Object.assign(report, result);
    if (!result.ready) process.exitCode = 1;
  } finally { await client.end({ timeout: 5 }); }
}
main().catch(error => {
  const allowed = ["INVALID_ARGUMENTS", "SCHEMA_BASE_MISSING", "SCHEMA_INCOMPLETE"];
  report.error = error instanceof Error && allowed.includes(error.message) ? error.message : "SCHEMA_CHECK_FAILED";
  process.exitCode = 1;
}).finally(() => console.log(JSON.stringify(report, null, 2)));
