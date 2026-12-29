-- MINE+ private Discord notification queue.
-- Run only after the exposed webhook has been revoked and the web app cleanup deployed.
-- No real credential belongs in this file or in SQL query history.
BEGIN;

CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

CREATE SCHEMA IF NOT EXISTS mineplus_private;
REVOKE ALL ON SCHEMA mineplus_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS mineplus_private.discord_notification_jobs (
  event_id uuid PRIMARY KEY,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'sending', 'sent', 'rejected', 'unknown', 'skipped')),
  enqueued_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  claimed_at timestamptz,
  completed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  http_status integer,
  discord_message_id text
);
ALTER TABLE mineplus_private.discord_notification_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mineplus_private.discord_notification_jobs FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS discord_notification_pending_idx
  ON mineplus_private.discord_notification_jobs (enqueued_at)
  WHERE state = 'pending';

-- Only public event display fields are included; user_id, contact_info,
-- descriptions, private candidates, and raw database records are never transmitted.
CREATE OR REPLACE FUNCTION mineplus_private.discord_event_payload(
  p_event_id uuid, p_title text, p_category text, p_area text,
  p_location text, p_start_at timestamptz, p_end_at timestamptz
)
RETURNS jsonb
LANGUAGE sql
SET search_path = ''
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'content',
    '【MINE+ 新着イベント】' || E'\n' ||
    'イベント名：' || pg_catalog.left(pg_catalog.regexp_replace(COALESCE(p_title, '未定'), '[[:cntrl:]]', ' ', 'g'), 150) || E'\n' ||
    'カテゴリ：' || pg_catalog.left(pg_catalog.regexp_replace(COALESCE(p_category, '未定'), '[[:cntrl:]]', ' ', 'g'), 40) || E'\n' ||
    '場所：' || pg_catalog.left(pg_catalog.regexp_replace(pg_catalog.concat_ws(' / ', p_area, p_location), '[[:cntrl:]]', ' ', 'g'), 180) || E'\n' ||
    '日程：' ||
      CASE WHEN p_start_at IS NULL THEN '未定'
        ELSE pg_catalog.to_char(p_start_at AT TIME ZONE 'Asia/Tokyo',
          CASE WHEN (p_start_at AT TIME ZONE 'Asia/Tokyo')::time = time '00:00'
            THEN 'YYYY/MM/DD' ELSE 'YYYY/MM/DD HH24:MI' END)
      END ||
      CASE WHEN p_end_at IS NULL THEN '' ELSE ' ～ ' ||
        pg_catalog.to_char(p_end_at AT TIME ZONE 'Asia/Tokyo',
          CASE WHEN (p_end_at AT TIME ZONE 'Asia/Tokyo')::time = time '00:00'
            THEN 'YYYY/MM/DD' ELSE 'YYYY/MM/DD HH24:MI' END)
      END || E'\n' ||
    '詳細：https://mine-plus.vercel.app/events/' || p_event_id::text,
    'allowed_mentions', pg_catalog.jsonb_build_object('parse', '[]'::jsonb, 'replied_user', false),
    'flags', 4
  );
$function$;

-- Trigger function must be able to insert into the non-exposed outbox on behalf of
-- any legitimate event writer, but cannot be invoked as a public RPC.
CREATE OR REPLACE FUNCTION mineplus_private.enqueue_discord_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME <> 'events' THEN
    RAISE EXCEPTION 'Unexpected Discord notification trigger source';
  END IF;
  IF NEW.status IS DISTINCT FROM 'published' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS NOT DISTINCT FROM 'published' THEN
      RETURN NEW;
    END IF;
  END IF;
  INSERT INTO mineplus_private.discord_notification_jobs (event_id)
    VALUES (NEW.id) ON CONFLICT (event_id) DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION mineplus_private.discord_event_payload(uuid,text,text,text,text,timestamptz,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION mineplus_private.enqueue_discord_event()
  FROM PUBLIC, anon, authenticated, service_role;

-- No HTTP call inside the event INSERT/UPDATE transaction.
-- Replace the legacy raw Supabase → Discord trigger, not the events table or its data.
DROP TRIGGER IF EXISTS "send-to-discord" ON public.events;
DROP TRIGGER IF EXISTS mineplus_enqueue_discord ON public.events;
CREATE TRIGGER mineplus_enqueue_discord
  AFTER INSERT OR UPDATE OF status ON public.events
  FOR EACH ROW EXECUTE FUNCTION mineplus_private.enqueue_discord_event();

-- Worker runs only under the trusted DB owner via a top-level CALL scheduled
-- separately. SECURITY INVOKER is intentional so transaction control is permitted.
-- A claim commits before the external request. Ambiguous outcomes are never
-- automatically retried (including a process crash after Discord accepted a send).
-- Keep the new webhook only in Vault, and do not put it in pg_net's readable queue.
CREATE OR REPLACE PROCEDURE mineplus_private.dispatch_discord_notifications()
LANGUAGE plpgsql
SECURITY INVOKER
AS $procedure$
DECLARE
  v_event_id uuid;
  v_event record;
  v_webhook text;
  v_status integer;
  v_response text;
  v_message_id text;
  v_state text;
  v_claimed_at timestamptz;
BEGIN
  FOR v_i IN 1..4 LOOP
    SELECT s.decrypted_secret INTO v_webhook
      FROM vault.decrypted_secrets s
      WHERE s.name = 'MINEPLUS_DISCORD_WEBHOOK_URL';
    -- Missing/invalid configuration never loses a job or blocks publication.
    IF v_webhook IS NULL OR
      v_webhook !~ '^https://discord[.]com/api(/v[0-9]+)?/webhooks/[0-9]+/[A-Za-z0-9_-]+$' THEN
      RETURN;
    END IF;

    v_event_id := NULL;
    UPDATE mineplus_private.discord_notification_jobs j
      SET state = 'sending', claimed_at = pg_catalog.clock_timestamp(),
          attempts = j.attempts + 1, completed_at = NULL,
          http_status = NULL, discord_message_id = NULL
      WHERE j.event_id = (
        SELECT q.event_id FROM mineplus_private.discord_notification_jobs q
          WHERE q.state = 'pending'
          ORDER BY q.enqueued_at, q.event_id
          LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING j.event_id, j.claimed_at INTO v_event_id, v_claimed_at;
    IF v_event_id IS NULL THEN RETURN; END IF;
    COMMIT;

    v_status := NULL;
    v_response := NULL;
    v_message_id := NULL;
    v_state := 'unknown';
    SELECT e.id, e.title, e.category, e.area, e.location, e.start_at, e.end_at
      INTO v_event
      FROM public.events e
      WHERE e.id = v_event_id AND e.status = 'published';
    IF NOT FOUND THEN
      v_state := 'skipped';
    ELSE
      BEGIN
        -- Per-call timeout and TLS defaults; no pg_net queue or public endpoint.
        PERFORM pg_catalog.set_config('http.curlopt_connecttimeout_ms', '3000', true);
        PERFORM pg_catalog.set_config('http.curlopt_timeout_ms', '5000', true);
        PERFORM pg_catalog.set_config('http.curlopt_ssl_verifypeer', '1', true);
        PERFORM pg_catalog.set_config('http.curlopt_ssl_verifyhost', '2', true);
        SELECT h.status, h.content INTO v_status, v_response FROM extensions.http_post(
          v_webhook || '?wait=true',
          mineplus_private.discord_event_payload(v_event.id, v_event.title,
            v_event.category, v_event.area, v_event.location, v_event.start_at, v_event.end_at)::text,
          'application/json'
        ) h;
        IF v_status BETWEEN 200 AND 299 THEN
          v_state := 'sent';
          BEGIN
            v_message_id := v_response::jsonb ->> 'id';
            IF v_message_id !~ '^[0-9]+$' THEN v_message_id := NULL; END IF;
          EXCEPTION WHEN OTHERS THEN
            v_message_id := NULL;
          END;
        ELSIF v_status BETWEEN 400 AND 499 AND v_status <> 408 THEN
          -- Discord explicitly rejected the message. The operator may requeue
          -- this row after a fix; rate limits are not immediately hammered.
          v_state := 'rejected';
        END IF;
      EXCEPTION WHEN OTHERS THEN
        -- A timeout/network failure may have occurred after a successful send.
        -- Never return or log a raw error containing the secret URL.
        v_state := 'unknown';
      END;
    END IF;

    UPDATE mineplus_private.discord_notification_jobs j
      SET state = v_state, completed_at = pg_catalog.clock_timestamp(),
          http_status = v_status, discord_message_id = v_message_id
      WHERE j.event_id = v_event_id AND j.state = 'sending' AND j.claimed_at = v_claimed_at;
    COMMIT;
  END LOOP;
END;
$procedure$;
REVOKE ALL ON PROCEDURE mineplus_private.dispatch_discord_notifications()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
