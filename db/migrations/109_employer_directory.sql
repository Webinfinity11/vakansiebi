-- Employers and their published contacts, kept for the call center after the vacancies
-- they came from are deleted. Filled by lib/server/employer-directory.ts.
CREATE TABLE IF NOT EXISTS employer_directory (
  employer_key text PRIMARY KEY,
  company text NOT NULL,
  names text[] NOT NULL DEFAULT '{}',
  name_keys text[] NOT NULL DEFAULT '{}',
  emails text[] NOT NULL DEFAULT '{}',
  phones text[] NOT NULL DEFAULT '{}',
  cities text[] NOT NULL DEFAULT '{}',
  sources text[] NOT NULL DEFAULT '{}',
  vacancies jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_posted text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employer_directory_recent ON employer_directory(last_posted DESC, employer_key);
