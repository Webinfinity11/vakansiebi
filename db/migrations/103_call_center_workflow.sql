DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'call_leads'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%outcome%'
  LOOP
    EXECUTE format('ALTER TABLE call_leads DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE call_leads ADD CONSTRAINT call_leads_outcome_check
  CHECK (outcome IS NULL OR outcome IN ('არ უპასუხა','გადასარეკია','დაინტერესდა','პრეზენტაცია უნდა','შეკვეთა / დათანხმდა','უარი','არასწორი ნომერი','აღარ დავუკავშირდეთ'));

ALTER TABLE call_leads
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS no_answer_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS contact_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_role text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS extra_phone text NOT NULL DEFAULT '';
ALTER TABLE call_lead_events
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '';

UPDATE call_leads l SET attempt_count = e.attempt_count
FROM (
  SELECT employer_key, count(*)::integer AS attempt_count
  FROM call_lead_events WHERE event_type = 'outcome_saved'
  GROUP BY employer_key
) e
WHERE l.employer_key = e.employer_key AND l.attempt_count = 0;
