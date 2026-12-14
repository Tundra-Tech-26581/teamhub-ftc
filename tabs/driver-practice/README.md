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
- **TV display** (`/driver-practice/display`): the clock, period and live score in big type over a glow that changes
  color with the match (auto, transition, driver-controlled, warning, last five seconds), a timeline of the periods,
  "+20 Hive tip" chips as points come in, "Counting the final score" after the buzzer, and the final score with the
  winner once the run is saved. Full screen, and it follows each new match by itself. `?team=<id>` pins it to one team.
- **Sounds** (TV, and the scorer if turned on), after the field's audio cues in Competition Manual Table 9-1: a charge
  at the start, beeps for the last seconds of every period (5 by default, set per period), a triple buzzer when auto
  ends, a 3-2-1 at the end of the transition, bells when driver-controlled starts, a chime and a whistle at the
  warning times (the last warning is the whistle), a 3-second buzzer at the end, and a foghorn when a running match
  is cancelled or reset. Made in the browser; the TV needs one tap on its speaker button first.
- **Counted after the period:** each way to score is "Live" or "After the period ends" (pieces at rest, parking). The
  scorer shows the after-period items in their own section, highlighted once the period is over (auto's during the
  transition), and on an **After the match** tab that opens when the buzzer sounds.
- **Scoring rules** (`/driver-practice/rules`): an editor for match periods (length, break after, which one is auto,
  warning times) and ways to score (count, done/not done, pick one, foul), with a working preview. Everyone can edit by
  default (permission `driver-practice.edit_rules`); every save keeps the previous version (last 50), which can be
  loaded back. Starts from BIOBUZZ (2026-27) or blank.
- **Save run** puts the match in the practice log: our alliance's total, auto score, points per item, and the other
  alliance's score. The match keeps its own copy of the rules, so editing rules never changes old runs.
- The math is in `scoring.ts` (tested in `scoring.test.ts`); tables and functions in `migrations/002_live_scoring.sql`.
