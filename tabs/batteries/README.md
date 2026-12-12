# Battery Tracker

**Purpose:** keep batteries charged and healthy.

- A card per battery: status (Charged / Needs charging / Weak, consider retiring), last charge, voltage and a voltage sparkline, charge-cycle count.
- One-tap logging: **Charged** (with an optional "Add voltage" afterwards), **Used**, **Test** (enter voltage), **Note**.
- **Where it is:** **On charger** and **Into robot**. Into robot also marks the battery that was in the robot (same team) as used, with one Undo. Each card shows the likely next steps; the rest are under the arrow.
- **Swap battery** (header, or **Swap** on the battery in the robot): pick what goes in from a list with ready batteries first, highest voltage first. The one coming out is marked used. Number keys 1–9 pick on a laptop.
- **Select** several batteries to put them on the charger or mark them charged or used at once, with Undo.
- **Test** offers one-tap readings (12.8 to 14.0 V) or an exact number.
- **Keyboard:** point at a battery and press S (swap, on the battery in the robot), O (on charger), C (charged), R (into robot), U (used), T (test) or N (note).
- **Labels**: printable QR codes, one per battery. Scanning one opens this tab with that battery highlighted.
- Status is derived from the log and team-editable thresholds (charged ≥ 13.0 V, weak < 12.5 V, recharge after 48 h by default).
- Home shows "3 batteries need charging". Each battery keeps its latest 200 log entries.

**Not for:** general parts inventory (Parts Inventory hides its battery category when this tab is on).

**Permissions:** log (everyone), add/retire/delete batteries (Captains, Mentors).
