# Scouting

**Purpose:** scout other teams and build a pick list. Nothing is tied to one season's game.

- **Forms:** your scouting lead builds this season's match and pit forms with counters, numbers, yes/no, choices,
  ratings, timers and notes, grouped in sections. "Copy last season's form" on New Season. Edits are versioned.
- **Scout:** phone-first entry with big counters. Pick **your station** once (Red 1, Red 2, Blue 1, Blue 2) and each
  match fills in the robot at that station from the schedule; after Submit the next match is ready (your own team's
  slot offers "Skip"). A match bar stays on screen with previous/next and a "you're N behind" jump, Submit stays
  within thumb reach, and the screen stays on while scouting.
- **Schedule from paper:** when FTCScout has no schedule yet (common until after an event), anyone who scouts can add
  it from the printed schedule: paste text (Google Lens "Copy text" on a photo works; times, field numbers and
  surrogate marks are ignored; Lens's one-cell-per-line output of a photographed table is read too, and a cell it
  garbled is shown as a blank to fill in) or type matches as they're announced. A team that plays only once is flagged as a
  likely misread. "On the field now" moves forward as scouts submit. FTCScout's schedule replaces it automatically when
  published; entries stay attached because both use Q1, Q2…. Start times are read from the paper too (or filled in
  from "Q1 at 10:30, every 7 min").
- **Our next match and notifications:** a strip shows each of our teams' next match, partner, expected time and when
  to queue, with a one-tap "on the field" so a small crew keeps the timing right. Every minute the server sends
  everyone on a team a phone notification before each of its matches ("coming up", then "queue now"; minutes set in
  the wizard), shifted by how late the event is running. When FTCScout has the schedule, its times are copied in
  automatically. Every 2 minutes during an event our team is in, FTCScout's live rankings are checked and the team
  is told when its rank changes (only at events that publish results live). Each kind can be muted per person on the
  Phone Notifications page.
- **Ranks, in the scoreboard's order:** league rank first (what FTC shows at league meets), then event, state and world
  (state/world are FTCScout's season OPR ranks; state only where FTCScout offers it). League rank comes from FIRST's FTC
  Events API (an admin connects it once on the Event tab with a free API key; synced every 10 minutes) or is typed
  from the scoreboard during a meet (used for the rest of the day). Changes notify the team. Rankings show a League
  column.
- **Two events in one day:** at the second event, a banner offers to copy the first one's pit interviews and match
  scouting (or Insights > Copy from another event; optionally only teams at this event). Copies keep their scout and
  match names, are marked with the event they came from, count in averages and pick scores, and never mark this
  event's matches as scouted. Copying again brings over only what's new.
- **Works without Wi-Fi:** Submit always works instantly. Entries wait on the phone ("3 waiting to upload") and upload
  by themselves when there's signal; each entry's id is made on the phone, so a retry can't create a duplicate.
  Anything the server refuses is shown with Try again and Discard.
- **How it works:** an in-app guide with a view each for match scouts (the match loop as a diagram, setup steps, good
  scouting habits, what to do without Wi-Fi), the scouting lead (before the event, coverage, pick list) and pit scouts.
  A banner offers it once per browser until someone opens or dismisses it.
- **Coverage (Teams > By match):** every robot in every match, green scouted, yellow waiting to upload, red played but
  missed. Tap a cell to scout that robot in that match.
- **Teams:** per-team averages from your scouting next to FTCScout OPR and rank; compare up to 3 teams side by side.
- **Pick list:** drag-and-drop ranking per event with notes and "do not pick".
- Scouting data is only visible to people in your program.

**Not for:** our own practice data (Driver Practice).

**Permissions:** scout (everyone), build forms (Captains, Mentors, Scouting Lead), edit pick list (same), delete entries (Captains, Mentors).
