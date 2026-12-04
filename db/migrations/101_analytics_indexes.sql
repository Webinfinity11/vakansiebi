-- Index value-first lookups for company vacancy analytics and blog view counts
-- so reads do not sequentially scan all-time analytics_daily or analytics_events.
CREATE INDEX IF NOT EXISTS analytics_daily_kind_value_day_idx
  ON analytics_daily(kind, value, day);
CREATE INDEX IF NOT EXISTS analytics_events_value_kind_created_idx
  ON analytics_events(value, kind, created_at);
