export const BRIFUNA_MIGRATION = "20261205000017_brifuna";
type Row = Record<string, unknown>;
export interface SchemaQueries {
  query<T extends Row = Row>(text: string, values?: string[]): Promise<T[]>;
}
export interface SchemaDatabase extends SchemaQueries {
  transaction(action: (queries: SchemaQueries) => Promise<void>): Promise<void>;
}
export async function inspectBrifunaSchema(db: SchemaQueries) {
  const [objects] = await db.query<Record<string, boolean>>(`SELECT
    to_regclass('public.x402_operations') IS NOT NULL AS x402,
    to_regclass('storage.buckets') IS NOT NULL AS storage,
    to_regclass('public.schema_migrations') IS NOT NULL AS ledger,
    to_regclass('public.brifuna_brands') IS NOT NULL AS brands,
    to_regclass('public.brifuna_orders') IS NOT NULL AS orders,
    to_regclass('public.brifuna_replays') IS NOT NULL AS replays,
    to_regclass('public.brifuna_refunds') IS NOT NULL AS refunds,
    to_regprocedure('public.brifuna_save_order(uuid,bigint,jsonb,bigint)') IS NOT NULL AS reservation`);
  const recorded = objects.ledger && (await db.query(
    "SELECT version FROM public.schema_migrations WHERE version=$1", [BRIFUNA_MIGRATION])).length === 1;
  const [buckets] = objects.storage ? await db.query<{ ready: boolean }>(`SELECT count(*)=2 AS ready
    FROM storage.buckets WHERE id IN ('brifuna-references','brifuna-assets') AND public=false`) : [];
  const checks = { x402: objects.x402, storage: objects.storage, brands: objects.brands,
    orders: objects.orders, replays: objects.replays, refunds: objects.refunds,
    reservation: objects.reservation, privateBuckets: buckets?.ready === true };
  return { ready: recorded && Object.values(checks).every(Boolean), recorded, checks };
}
export async function applyBrifunaSchema(db: SchemaDatabase, migration: string) {
  let applied = false;
  await db.transaction(async tx => {
    await tx.query("SET LOCAL lock_timeout='5s'");
    await tx.query("SET LOCAL statement_timeout='30s'");
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('brifuna:schema',0))");
    const before = await inspectBrifunaSchema(tx);
    if (!before.checks.x402 || !before.checks.storage) throw new Error("SCHEMA_BASE_MISSING");
    if (before.recorded) {
      if (!before.ready) throw new Error("SCHEMA_INCOMPLETE");
      return;
    }
    await tx.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    await tx.query("ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY");
    await tx.query(migration);
    await tx.query("INSERT INTO public.schema_migrations(version) VALUES($1)", [BRIFUNA_MIGRATION]);
    if (!(await inspectBrifunaSchema(tx)).ready) throw new Error("SCHEMA_INCOMPLETE");
    applied = true;
  });
  const result = await inspectBrifunaSchema(db);
  if (!result.ready) throw new Error("SCHEMA_INCOMPLETE");
  return { ...result, applied };
}
