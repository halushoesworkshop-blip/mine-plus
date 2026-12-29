-- Run only in a disposable test database. No network requests are made here.
-- Install 01_install.sql before this test. Do not run against production.
BEGIN;
DO $test$
DECLARE
  v_payload jsonb;
  v_event_id uuid := '00000000-0000-0000-0000-000000000001';
BEGIN
  SELECT mineplus_private.discord_event_payload(
    v_event_id, '試験@everyone', 'art', '秋芳地区', '秋芳洞',
    '2026-12-29T15:00:00Z'::timestamptz,
    '2027-01-03T07:00:00Z'::timestamptz
  ) INTO v_payload;
  IF v_payload->'allowed_mentions'->'parse' <> '[]'::jsonb THEN
    RAISE EXCEPTION 'mentions were not disabled';
  END IF;
  IF v_payload->>'content' NOT LIKE '%2026/12/30 ～ 2027/01/03 16:00%' THEN
    RAISE EXCEPTION 'JST date/range rendering failed';
  END IF;
  IF v_payload->>'content' NOT LIKE '%/events/00000000-0000-0000-0000-000000000001' THEN
    RAISE EXCEPTION 'event link missing';
  END IF;
  IF pg_catalog.length(v_payload->>'content') >= 1000 OR v_payload ? 'user_id' OR v_payload ? 'contact_info' THEN
    RAISE EXCEPTION 'payload contains unintended data or is too long';
  END IF;
  IF pg_catalog.has_schema_privilege('anon', 'mineplus_private', 'USAGE')
    OR pg_catalog.has_schema_privilege('authenticated', 'mineplus_private', 'USAGE')
    OR pg_catalog.has_table_privilege('anon', 'mineplus_private.discord_notification_jobs', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'mineplus_private.discord_notification_jobs', 'SELECT')
    OR pg_catalog.has_function_privilege('authenticated', 'mineplus_private.enqueue_discord_event()', 'EXECUTE') THEN
    RAISE EXCEPTION 'private queue can be accessed by a client role';
  END IF;
END;
$test$;
ROLLBACK;
