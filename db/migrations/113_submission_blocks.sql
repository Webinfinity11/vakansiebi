-- Senders whose vacancies are no longer accepted: one address or a whole company domain.
CREATE TABLE submission_blocks (
  value text PRIMARY KEY CHECK (value = lower(value) AND length(value) BETWEEN 4 AND 254),
  company text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
