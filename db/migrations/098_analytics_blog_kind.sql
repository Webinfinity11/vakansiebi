-- Blog article reads, by slug, so the blog can show how many times an article was read.
ALTER TABLE analytics_events DROP CONSTRAINT IF EXISTS analytics_events_kind_check;
ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_kind_check
  CHECK (kind IN ('search','search_empty','view','outbound','filter','save','saved_search','application',
                  'call','cv','email','apply','post','resume','action','blog'));
