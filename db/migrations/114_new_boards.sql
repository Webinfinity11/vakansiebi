-- Three boards added on 2026-12-28. Registered switched off, like every new source: an
-- adapter must not start collecting by being deployed. Once a day, as all sources since
-- 2026-12-21; the worker reads them under a browser name, five seconds apart.
INSERT INTO sources(id,name,enabled,auto_enabled,auto_publish,interval_minutes,retired)
VALUES ('jobify','jobify.ge',false,false,false,1440,false),
       ('teacherjobs','teacherjobs.ge',false,false,false,1440,false),
       ('bemor','bemor.io',false,false,false,1440,false)
ON CONFLICT (id) DO NOTHING;
