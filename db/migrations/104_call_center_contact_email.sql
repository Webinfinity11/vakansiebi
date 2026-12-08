ALTER TABLE call_leads ADD COLUMN IF NOT EXISTS contact_email text NOT NULL DEFAULT '';
