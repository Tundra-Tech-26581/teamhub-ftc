-- Announcer countdown before a practice match (Tundra Tech customization, December 2026).
-- Start can put the clock's start a few seconds ahead (p_lead_ms), so the TV plays "This match begins in 3, 2, 1, GO"
-- and the charge lands on the clock's first second. Every other action is the same as the two-argument version (002).
create or replace function drv_match_control(p_match uuid, p_action text, p_lead_ms int) returns drv_matches
language plpgsql set search_path = public as $$
declare
  m drv_matches;
begin
  if p_action <> 'start' then
    return drv_match_control(p_match, p_action);
  end if;
  update drv_matches d set state = 'running', paused_at = null, paused_ms = 0, updated_at = now(),
    started_at = now() + make_interval(secs => greatest(0, least(coalesce(p_lead_ms, 0), 15000)) / 1000.0),
    rules = coalesce((select jsonb_build_object('periods', r.periods, 'elements', r.elements, 'penaltyMode', r.penalty_mode)
                      from drv_rulesets r where r.id = d.ruleset_id), d.rules)
  where d.id = p_match and d.state = 'ready' returning * into m;
  if m.id is null then
    raise exception 'That match has moved on (someone else may have changed it). Reload and try again.' using errcode = 'P0002';
  end if;
  return m;
end $$;
