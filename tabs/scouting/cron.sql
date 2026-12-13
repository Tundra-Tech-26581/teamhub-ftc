-- Match notifications for our teams ("coming up", "queue now"): checked every minute. Minutes are set in the setup
-- wizard (Edit > Tabs > Scouting).
select cron.schedule('sct_match_alerts', '* * * * *', $$ select public.sct_send_match_alerts({{settings.queueMinutes}}, {{settings.headsUpMinutes}}) $$);
-- Rank changes for our teams at events happening now: ask FTCScout every 2 minutes, read the answers a minute later.
-- (Turned off in the setup wizard by unticking "Rank notifications".)
select cron.schedule('sct_rank_request', '*/2 * * * *', $$ select public.sct_rank_request() where {{settings.rankAlerts}} $$);
select cron.schedule('sct_rank_collect', '1-59/2 * * * *', $$ select public.sct_rank_collect() $$);
-- League ranks from FIRST's FTC Events API (only once an admin has entered the API key): ask every 5 minutes (FIRST
-- updates league rankings live at meets); answers are read every minute, so a league found is ranked straight away.
select cron.schedule('sct_league_request', '*/5 * * * *', $$ select public.sct_league_request() $$);
select cron.schedule('sct_league_collect', '* * * * *', $$ select public.sct_league_collect() $$);
