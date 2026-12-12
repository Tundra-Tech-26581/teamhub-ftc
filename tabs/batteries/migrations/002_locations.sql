-- Where a battery is: on the charger ('charging') or in the robot ('in_robot').
-- Widens the allowed log kinds; every existing row stays valid, and older versions of the site ignore the new kinds.
alter table bat_logs drop constraint if exists bat_logs_kind_check;
alter table bat_logs add constraint bat_logs_kind_check
  check (kind in ('charged', 'tested', 'used', 'note', 'charging', 'in_robot'));
