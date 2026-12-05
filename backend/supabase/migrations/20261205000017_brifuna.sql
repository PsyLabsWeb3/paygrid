-- Service-role only: clients access records through authenticated Hono routes.
CREATE TABLE public.brifuna_brands (
  owner_id text PRIMARY KEY, document jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.brifuna_orders (
  id uuid PRIMARY KEY, owner_id text NOT NULL, document jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (document->>'id'=id::text AND document->>'ownerId'=owner_id)
);
CREATE INDEX brifuna_orders_owner ON public.brifuna_orders(owner_id,created_at DESC);
CREATE INDEX brifuna_orders_state ON public.brifuna_orders((document->>'state'),updated_at);
CREATE TABLE public.brifuna_replays (hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE TABLE public.brifuna_refunds (
  order_id uuid PRIMARY KEY REFERENCES public.brifuna_orders(id), payer text NOT NULL,
  asset text NOT NULL, amount_atomic text NOT NULL CHECK(amount_atomic ~ '^[1-9][0-9]*$'),
  reason text NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','submitted','confirmed')),
  tx_hash text UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.brifuna_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brifuna_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brifuna_replays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brifuna_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brifuna_brands,public.brifuna_orders,public.brifuna_replays,public.brifuna_refunds FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.brifuna_brands,public.brifuna_orders,public.brifuna_replays,public.brifuna_refunds TO service_role;

CREATE FUNCTION public.brifuna_save_order(p_id uuid,p_version bigint,p_document jsonb,p_balance bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE current_order brifuna_orders; reserved bigint; outstanding bigint; next_document jsonb;
BEGIN
  -- Shared inventory lock precedes per-order lock on every write.
  PERFORM pg_advisory_xact_lock(hashtextextended('brifuna:reelmotion',0));
  SELECT * INTO STRICT current_order FROM brifuna_orders WHERE id=p_id FOR UPDATE;
  IF current_order.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF p_document->>'id' IS DISTINCT FROM p_id::text OR p_document->>'ownerId' IS DISTINCT FROM current_order.owner_id
    THEN RAISE EXCEPTION 'IMMUTABLE_ORDER'; END IF;
  IF current_order.document ? 'payment' AND (
    p_document->'quote' IS DISTINCT FROM current_order.document->'quote' OR
    p_document->'proposals' IS DISTINCT FROM current_order.document->'proposals' OR
    p_document->'brand' IS DISTINCT FROM current_order.document->'brand' OR
    p_document->'approvalSignature' IS DISTINCT FROM current_order.document->'approvalSignature' OR
    p_document->'payment'->>'authorizationKey' IS DISTINCT FROM current_order.document->'payment'->>'authorizationKey' OR
    p_document->'payment'->>'ciphertext' IS DISTINCT FROM current_order.document->'payment'->>'ciphertext'
  ) THEN RAISE EXCEPTION 'IMMUTABLE_ORDER'; END IF;
  IF p_balance IS NOT NULL THEN
    SELECT coalesce(sum(
      CASE WHEN document->>'state' IN ('quoted','approved','authorized')
        THEN (document->'quote'->>'credits')::bigint
        ELSE (SELECT coalesce(sum((item->>'credits')::bigint),0)
              FROM jsonb_array_elements(document->'items') item WHERE item->>'state'='queued')
      END),0) INTO reserved
    FROM brifuna_orders WHERE id<>p_id AND (
      (document->>'state' IN ('quoted','approved','authorized') AND (document->'quote'->>'expiresAt')::timestamptz>now())
      OR document->>'state' IN ('payment_pending','generating'));
    IF EXISTS(SELECT 1 FROM brifuna_orders o, jsonb_array_elements(o.document->'items') item
      WHERE o.id<>p_id AND item->>'state' IN ('submitting','unknown'))
      THEN RAISE EXCEPTION 'INSUFFICIENT_CREDITS'; END IF;
    outstanding=(p_document->'quote'->>'credits')::bigint;
    IF p_balance<reserved+outstanding THEN RAISE EXCEPTION 'INSUFFICIENT_CREDITS'; END IF;
  END IF;
  next_document=p_document || jsonb_build_object('version',p_version+1,'updatedAt',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  UPDATE brifuna_orders SET document=next_document,version=p_version+1,updated_at=now() WHERE id=p_id;
  RETURN next_document;
END $$;
REVOKE ALL ON FUNCTION public.brifuna_save_order(uuid,bigint,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.brifuna_save_order(uuid,bigint,jsonb,bigint) TO service_role;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('brifuna-references','brifuna-references',false,5242880,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO NOTHING;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('brifuna-assets','brifuna-assets',false,15728640,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO NOTHING;
