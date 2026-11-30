-- Both features were removed and both tables were empty on production (2026-12-01):
-- message templates (the composer opens with a short ready text instead) and CV invites.
DROP TABLE IF EXISTS company_message_templates;
DROP TABLE IF EXISTS company_cv_invites;
