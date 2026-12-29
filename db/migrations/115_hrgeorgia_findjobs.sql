-- hrgeorgia.ge and findjobs.ge (owner, 2026-12-28), switched on with tight limits: once a
-- day, at most 60 vacancies and five minutes a run, no repair passes. Each board's vacancy
-- sitemap is its whole listing, so one listing request a run. findjobs.ge is read for its own
-- postings only (about 70); the pages it copies from other boards are never imported.
-- Both are read under the crawler's own name, not a browser's.
INSERT INTO sources(id,name,enabled,auto_enabled,auto_publish,interval_minutes,retired,
  discovery_page_limit,batch_limit,budget_minutes,repair_limit)
VALUES ('hrgeorgia','hrgeorgia.ge',true,true,true,1440,false,0,60,5,0),
       ('findjobs','findjobs.ge',true,true,true,1440,false,0,60,5,0)
ON CONFLICT (id) DO NOTHING;
