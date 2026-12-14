-- Live matches that were never saved (tests, cancelled runs) are removed after 14 days; saved ones stay with their run.
select cron.schedule('drv_prune_matches', '37 4 * * *', $$
  delete from public.drv_matches where state <> 'saved' and created_at < now() - interval '14 days'
$$);
