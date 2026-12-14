# Driver Practice

**Purpose:** track our own practice driving performance.

- Log runs with driver + operator, run type (full match, auto, driver-controlled, drill), total and auto score.
- **Your own metrics:** captains define what to measure each season (cycles, pieces scored, endgame success…) with the
  form builder. Nothing is hard-coded to one game.
- Score-over-time chart per driver pair, averages and best runs.

**Not for:** scouting other teams (Scouting).

**Permissions:** log runs (everyone), choose metrics (Captains, Mentors).

## Live scoring (Tundra Tech customization)

- **Score live** (`/driver-practice/live`): pick the scoring rules, full match / auto only / driver-controlled only,
  just our robot or two alliances, driver and operator. Then Start, Pause, End and big +/- buttons for each way to
  score, grouped by period (the tabs follow the clock). Works on a phone, a tablet or a laptop. With two alliances, each
  device remembers which side it scores, so two people can score at once; taps are added on the server, so none are lost.
- **TV display** (`/driver-practice/display`): the clock, period and live score in big type, with full screen and
  field-style sounds (start, end of auto, driver-controlled start, warnings, end). It follows each new match by itself.
  `?team=<id>` pins it to one team.
- **Scoring rules** (`/driver-practice/rules`): an editor for match periods (length, break after, which one is auto,
  warning times) and ways to score (count, done/not done, pick one, foul), with a working preview. Everyone can edit by
  default (permission `driver-practice.edit_rules`); every save keeps the previous version (last 50), which can be
  loaded back. Starts from BIOBUZZ (2026-27) or blank.
- **Save run** puts the match in the practice log: our alliance's total, auto score, points per item, and the other
  alliance's score. The match keeps its own copy of the rules, so editing rules never changes old runs.
- The math is in `scoring.ts` (tested in `scoring.test.ts`); tables and functions in `migrations/002_live_scoring.sql`.
