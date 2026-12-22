-- The paid "სტანდარტული" package (30 GEL). The stored tier is 'basic': 'standard'
-- already means the free placement on every existing vacancy and submission.
ALTER TABLE jobs DROP CONSTRAINT jobs_placement_tier_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_placement_tier_check
  CHECK (placement_tier IN ('standard','basic','vip','premium'));
ALTER TABLE job_submissions DROP CONSTRAINT job_submissions_requested_placement_check;
ALTER TABLE job_submissions ADD CONSTRAINT job_submissions_requested_placement_check
  CHECK (requested_placement IN ('standard','basic','vip','premium'));
ALTER TABLE job_invoices DROP CONSTRAINT job_invoices_placement_tier_check;
ALTER TABLE job_invoices ADD CONSTRAINT job_invoices_placement_tier_check
  CHECK (placement_tier IN ('basic','vip','premium'));
