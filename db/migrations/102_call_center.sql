CREATE TABLE IF NOT EXISTS call_operators (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
 display_name text NOT NULL, role text NOT NULL DEFAULT 'operator' CHECK(role IN ('operator','supervisor')),
 password_hash text NOT NULL, must_change_password boolean NOT NULL DEFAULT true,
 enabled boolean NOT NULL DEFAULT true, last_login_at timestamptz, password_changed_at timestamptz,
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS call_operator_sessions (
 token_hash text PRIMARY KEY, operator_id uuid NOT NULL REFERENCES call_operators(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_sessions_operator ON call_operator_sessions(operator_id);
CREATE INDEX IF NOT EXISTS call_sessions_expiry ON call_operator_sessions(expires_at);
CREATE TABLE IF NOT EXISTS call_login_attempts (
 id bigserial PRIMARY KEY, network_hash text NOT NULL, username_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_attempts_created ON call_login_attempts(created_at);
CREATE INDEX IF NOT EXISTS call_attempts_network ON call_login_attempts(network_hash);
CREATE INDEX IF NOT EXISTS call_attempts_username ON call_login_attempts(username_hash);
CREATE TABLE IF NOT EXISTS call_leads (
 employer_key text PRIMARY KEY, company_name_snapshot text NOT NULL DEFAULT '', phone_snapshot text NOT NULL DEFAULT '', email_snapshot text NOT NULL DEFAULT '',
 assigned_operator_id uuid REFERENCES call_operators(id) ON DELETE SET NULL, assigned_actor_label text NOT NULL DEFAULT '', assigned_is_admin boolean NOT NULL DEFAULT false,
 claimed_at timestamptz, status text NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','closed')),
 outcome text CHECK(outcome IS NULL OR outcome IN ('არ უპასუხა','გადასარეკია','დაინტერესდა','პრეზენტაცია უნდა','უარი','აღარ დავუკავშირდეთ')),
 next_step text NOT NULL DEFAULT '', followup_at timestamptz, note text NOT NULL DEFAULT '', is_urgent boolean NOT NULL DEFAULT false,
 do_not_contact boolean NOT NULL DEFAULT false, last_call_at timestamptz, last_vacancies_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
 version integer NOT NULL DEFAULT 1, updated_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_leads_operator ON call_leads(assigned_operator_id);
CREATE INDEX IF NOT EXISTS call_leads_status ON call_leads(status);
CREATE INDEX IF NOT EXISTS call_leads_updated ON call_leads(updated_at DESC);
CREATE INDEX IF NOT EXISTS call_leads_followup ON call_leads(followup_at) WHERE followup_at IS NOT NULL AND status='in_progress';
CREATE TABLE IF NOT EXISTS call_lead_events (
 id bigserial PRIMARY KEY, employer_key text NOT NULL REFERENCES call_leads(employer_key) ON DELETE CASCADE,
 actor_type text NOT NULL CHECK(actor_type IN ('operator','admin','system')), actor_operator_id uuid REFERENCES call_operators(id) ON DELETE SET NULL,
 actor_name text NOT NULL, event_type text NOT NULL CHECK(event_type IN ('claimed','reassigned','released','outcome_saved','note_updated','urgent_toggled','dnc_toggled')),
 outcome text, followup_at timestamptz, next_step text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', meta jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_events_lead ON call_lead_events(employer_key,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS call_events_created ON call_lead_events(created_at DESC);
CREATE TABLE IF NOT EXISTS call_queue_settings (
 id smallint PRIMARY KEY DEFAULT 1 CHECK(id=1), default_recent_days integer NOT NULL DEFAULT 7 CHECK(default_recent_days BETWEEN 1 AND 90),
 require_phone_for_new boolean NOT NULL DEFAULT false, call_script_hint text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO call_queue_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
