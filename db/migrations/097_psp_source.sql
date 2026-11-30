-- Official employer board. Enable only after manual review and target-checkout checks.
INSERT INTO sources(id,name,enabled,auto_enabled,auto_publish,interval_minutes,retired)
VALUES ('psp','vacancy.psp.ge',false,false,false,180,false)
ON CONFLICT (id) DO NOTHING;
