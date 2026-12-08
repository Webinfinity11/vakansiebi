ALTER TABLE call_queue_settings ALTER COLUMN require_phone_for_new SET DEFAULT true;
UPDATE call_queue_settings SET require_phone_for_new = true WHERE id = 1;
ALTER TABLE call_leads
  ADD COLUMN IF NOT EXISTS email_outreach_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_outreach_sent_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email_outreach_count integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS call_leads_email_sent ON call_leads(email_outreach_sent_at) WHERE email_outreach_sent_at IS NOT NULL;
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'call_lead_events'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE call_lead_events DROP CONSTRAINT %I', constraint_name);
  END LOOP;
  ALTER TABLE call_lead_events ADD CONSTRAINT call_lead_events_event_type_check
    CHECK (event_type IN ('claimed','reassigned','released','outcome_saved','note_updated','urgent_toggled','dnc_toggled','email_outreach_marked'));
END $$;
