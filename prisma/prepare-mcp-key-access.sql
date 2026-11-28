-- Copy the legacy grant once. Subsequent runs must preserve individual choices.
DO $$
BEGIN
  IF to_regclass('mcp_api_keys') IS NOT NULL AND NOT EXISTS (
    SELECT FROM pg_attribute
    WHERE attrelid = to_regclass('mcp_api_keys') AND attname = 'writes_enabled' AND NOT attisdropped
  ) THEN
    ALTER TABLE mcp_api_keys ADD COLUMN writes_enabled boolean NOT NULL DEFAULT false;
    UPDATE mcp_api_keys AS k SET writes_enabled = true
    FROM users AS u
    WHERE k.user_id = u.id AND k.revoked_at IS NULL AND u.mcp_writes_enabled;
  END IF;
END $$;
