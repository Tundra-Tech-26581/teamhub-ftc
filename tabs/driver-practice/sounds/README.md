# Live scoring sounds

Field-style sounds for the TV display and the scorer (`ui/live.ts` plays them; `scoring.ts` decides when). Collected by
the team (Nyx, December 2026): "These sounds are free to use at your discretion." Converted from FLAC to mono 112 kbps
MP3 so every browser can play them (about 0.5 MB total, downloaded only when someone turns sound on).

| File | Original | Plays |
|---|---|---|
| `announce-countdown.mp3` | (1) this-match-begins-in-3-2-1-go | 5.01 s before the clock starts (the clock starts on "GO"), when Start is used with the announcer |
| `charge.mp3` | (2) charge-start-match | 0.5 s before the announcer ends (0.67 s after the clock starts); right on the start without the announcer |
| `auto-end.mp3` | (3) endauto | end of autonomous |
| `pick-up-controllers.mp3` | (5) drivers-pick-up-controllers | 2 s into the transition, after the end-of-auto buzzer |
| `teleop-321.mp3` | (4) 3-2-1-Driver-Period-Start | 3 s before driver-controlled starts ("1" lands 1 s before) |
| `teleop-start.mp3` | (6) driver-period-start | driver-controlled starts |
| `chimes.mp3` | (7) windchimes-1-minute-warning | earlier warning times (BIOBUZZ: 1:00, flowers unlock) |
| `whistle.mp3` | (8) whistle-endgame-open | the last warning time (BIOBUZZ: 0:20) |
| `match-end.mp3` | (9) endmatch | end of the match (or End pressed) |
| `results.mp3` | (10) match-results | the run is saved and the TV shows the final score |
| `foghorn.mp3` | foghorn-match-cancled | a running match is cancelled or reset |
| `unmute.mp3` | unmute | someone turns sound on |

The countdown beeps in the last seconds of each period are tones made in the browser. If a file is missing or can't
load, its cue falls back to a made-up tone. If a recording is replaced, re-measure its timing: `ANNOUNCE`,
`PICK_UP_AFTER_MS` and `READY_321_MS` in `scoring.ts` were measured from these files.
