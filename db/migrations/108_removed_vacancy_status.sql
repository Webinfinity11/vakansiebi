-- Unblocking can put an employer's vacancies back: remember which were live.
ALTER TABLE removed_vacancies ADD COLUMN previous_status text;

CREATE OR REPLACE FUNCTION record_removed_vacancy() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.employer_suppression_id IS NOT NULL THEN
    INSERT INTO removed_vacancies(job_id,suppression_id,snapshot,previous_status)
      VALUES(NEW.id,NEW.employer_suppression_id,NEW.draft,CASE WHEN TG_OP='UPDATE' THEN OLD.status END)
      ON CONFLICT(job_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
