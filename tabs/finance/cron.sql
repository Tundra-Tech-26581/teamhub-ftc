-- HCB sync: ask HCB for new transactions every 15 minutes, and read the answers 2 minutes later.
select cron.schedule('fin_hcb_sync', '*/15 * * * *', $$ select public.fin_hcb_sync() $$);
select cron.schedule('fin_hcb_collect', '2-59/15 * * * *', $$ select public.fin_hcb_collect() $$);
