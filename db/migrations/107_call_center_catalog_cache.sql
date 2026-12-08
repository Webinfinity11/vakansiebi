CREATE TABLE IF NOT EXISTS call_center_catalog_cache (
  cache_key text PRIMARY KEY,
  watermark text NOT NULL,
  tbilisi_day text NOT NULL,
  payload bytea NOT NULL,
  built_at timestamptz NOT NULL DEFAULT now()
);
