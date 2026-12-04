-- Separate shared JOBX CV base access, automatic scraped-job syncing, and
-- public branding verification from self-service registration:
-- 1. Self-registered companies start with an empty workspace and empty CV base,
--    can post their own vacancies (for moderation) and upload their own CVs.
-- 2. Only an administrator can share the JOBX CV base (cv_base_enabled) or
--    attach existing scraped vacancies (auto_sync_jobs).
-- 3. Unverified self-registered profiles (profile_verified = false) cannot
--    overwrite branding or CV Box on unowned scraped employers' public pages.
ALTER TABLE company_profiles
  ADD COLUMN IF NOT EXISTS cv_base_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_sync_jobs boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS profile_verified boolean NOT NULL DEFAULT true;

-- Existing self-registered accounts (generated u<32hex> owner usernames) start
-- unverified for unowned scraped pages and never auto-attach scraped jobs.
UPDATE company_profiles p
   SET profile_verified = false
 WHERE EXISTS (
         SELECT 1 FROM company_accounts a
          WHERE a.company_key = p.company_key
            AND a.role = 'owner'
            AND a.username ~ '^u[0-9a-f]{32}$'
       );

-- Existing admin-created accounts that already own imported vacancies retain
-- automatic syncing for future listings under their attached company names.
UPDATE company_profiles p
   SET auto_sync_jobs = true
 WHERE p.profile_verified
   AND EXISTS (
         SELECT 1 FROM company_job_ownership o
         JOIN jobs j ON j.id = o.job_id
          WHERE o.company_key = p.company_key
            AND COALESCE(j.draft->>'source', '') <> 'JOBX'
       );
