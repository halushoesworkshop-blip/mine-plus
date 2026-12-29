-- Explicitly run as postgres only after 01_install and Vault configuration
-- have been verified. A single top-level CALL lets the worker commit its claim.
-- No credentials in the Cron command.
DO $check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets
      WHERE name = 'MINEPLUS_DISCORD_WEBHOOK_URL'
        AND decrypted_secret ~ '^https://discord[.]com/api(/v[0-9]+)?/webhooks/[0-9]+/[A-Za-z0-9_-]+$') THEN
    RAISE EXCEPTION 'Discord notification secret is missing or invalid; configure Vault before enabling Cron';
  END IF;
END;
$check$;
SELECT cron.schedule(
  'mineplus-discord-notifications',
  '* * * * *',
  'CALL mineplus_private.dispatch_discord_notifications()'
);
