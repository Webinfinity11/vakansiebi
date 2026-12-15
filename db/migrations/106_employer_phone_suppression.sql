-- Phone opt-outs apply to future URLs too, at the shared DB publication guard.
ALTER TABLE employer_suppressions ADD COLUMN phones text[] NOT NULL DEFAULT '{}';
ALTER TABLE employer_suppressions DROP CONSTRAINT employer_suppressions_check;
ALTER TABLE employer_suppressions ADD CONSTRAINT employer_suppressions_check
  CHECK (email IS NOT NULL OR cardinality(company_keys)>0 OR cardinality(source_urls)>0 OR cardinality(phones)>0);

CREATE FUNCTION employer_phone_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  WITH digits AS (
    SELECT regexp_replace(value,'[^0-9]','','g') n
    WHERE value ~ '^[+0-9[:space:]().-]+$'
  ), normalized AS (
    SELECT CASE WHEN n LIKE '00995%' THEN substr(n,6)
      WHEN n LIKE '995%' THEN substr(n,4)
      WHEN length(n)=10 AND n LIKE '0%' THEN substr(n,2) ELSE n END n FROM digits
  ) SELECT '+995'||n FROM normalized WHERE n ~ '^[235][0-9]{8}$'
$$;

CREATE FUNCTION employer_vacancy_phones(v jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  -- Description, facts and application links contain source-extracted contacts.
  -- Exclude the vacancy URL, so a numeric source ID cannot become a phone match.
  SELECT coalesce(array_agg(DISTINCT phone) FILTER (WHERE phone IS NOT NULL),'{}'::text[])
  FROM (
    SELECT employer_phone_key(m[1]) phone FROM regexp_matches(
      jsonb_build_array(v->'description',v->'facts',v->'applicationLinks')::text,
      '(?<![[:alnum:]@])((?:(?:\+?995|00995)[ ().-]*|0)?[235](?:[ ().-]*[0-9]){8})(?![[:alnum:]])', 'g') m
  ) numbers
$$;

CREATE OR REPLACE FUNCTION employer_suppression_for(v jsonb) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT s.id FROM employer_suppressions s WHERE s.active AND (
    employer_removal_key(v->>'company')=ANY(s.company_keys)
    OR v->>'url'=ANY(s.source_urls)
    OR s.email IN (SELECT lower(m[1]) FROM regexp_matches(v::text,
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}', 'g') m)
    OR (cardinality(s.phones)>0 AND s.phones && employer_vacancy_phones(v))
  ) AND NOT employer_source_allowed(v,s.allowed_source_hosts)
  ORDER BY s.created_at,s.id LIMIT 1
$$;
