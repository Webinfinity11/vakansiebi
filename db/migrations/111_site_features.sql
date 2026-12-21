-- Switches an admin can flip without a release. Swipe starts paused (owner, 2026-12-21).
CREATE TABLE IF NOT EXISTS site_features (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  swipe_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO site_features(id, swipe_enabled) VALUES (true, false) ON CONFLICT DO NOTHING;
