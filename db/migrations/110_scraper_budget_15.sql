-- Sources run once a day since 2026-12-21; jobs.ge needs more than 8 minutes at its
-- 5-second crawl delay to import new vacancies and finish the daily removal walk.
ALTER TABLE sources DROP CONSTRAINT IF EXISTS sources_budget_minutes_check;
ALTER TABLE sources ADD CONSTRAINT sources_budget_minutes_check CHECK (budget_minutes BETWEEN 1 AND 15);
UPDATE sources SET budget_minutes=15 WHERE id='jobs';
