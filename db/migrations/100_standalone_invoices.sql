-- Support standalone company invoices (not yet tied to an existing job_id),
-- payer tax ID (ს/კ), custom service description, and payee tax ID / IE status.
SET LOCAL lock_timeout = '3s';
ALTER TABLE job_invoices ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE job_invoices ADD COLUMN IF NOT EXISTS payer_tax_id text NOT NULL DEFAULT '';
ALTER TABLE job_invoices ADD COLUMN IF NOT EXISTS payee_tax_id text NOT NULL DEFAULT '';
ALTER TABLE job_invoices ADD COLUMN IF NOT EXISTS service_description text NOT NULL DEFAULT '';
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS payee_tax_id text NOT NULL DEFAULT '';
UPDATE billing_settings
   SET payee_name = 'ი/მ ლუკა კაპანაძე',
       updated_at = now()
 WHERE id = true
   AND payee_name = 'ლუკა კაპანაძე';
