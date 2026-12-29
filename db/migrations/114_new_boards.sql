-- Boards added on 2026-12-28, switched on (owner: "make them switched on so they import, and
-- keep the limits tight so nothing is spent for nothing"). The worker reads them under a
-- browser name, five seconds apart. No repair passes anywhere (repair_limit 0).
--
-- jobify, teacherjobs, bemor: ordinary boards, once a day like every source since 2026-12-21,
-- at most 60 vacancies and five minutes a run.
-- selfrecruit, helio: no listing of their own; each run reads the career boards of the next 41
-- employers we already know (discovery_cursor). Three runs a day cover selfrecruit's 109 boards
-- daily and Helio's 150 board pages in a little over a day.
INSERT INTO sources(id,name,enabled,auto_enabled,auto_publish,interval_minutes,retired,
  discovery_page_limit,batch_limit,budget_minutes,repair_limit)
VALUES ('jobify','jobify.ge',true,true,true,1440,false,10,60,5,0),
       ('teacherjobs','teacherjobs.ge',true,true,true,1440,false,5,60,5,0),
       ('bemor','bemor.io',true,true,true,1440,false,0,60,5,0),
       ('selfrecruit','selfrecruit.ge',true,true,true,360,false,40,60,8,0),
       ('helio','helio-ai.com',true,true,true,360,false,40,60,8,0)
ON CONFLICT (id) DO NOTHING;
-- v.dk.ge is now read to its last page (9 pages of 21 on 2026-12-28) at five seconds a page;
-- one extra page and four minutes would stop the walk short and nothing would be nominated.
UPDATE sources SET discovery_page_limit=GREATEST(discovery_page_limit,15),
  budget_minutes=GREATEST(budget_minutes,8) WHERE id='dk';
-- joob.ge returns with its removal check (worker/day-archives.ts). Twice a day is enough for a
-- four-day import window and keeps a taken-down advertisement here for half a day at most;
-- the first run also removes what the board deleted while the source was off.
UPDATE sources SET enabled=true,auto_enabled=true,interval_minutes=720,batch_limit=100,
  budget_minutes=8,repair_limit=0,removal_swept_at=NULL,next_run_at=now() WHERE id='joob';
