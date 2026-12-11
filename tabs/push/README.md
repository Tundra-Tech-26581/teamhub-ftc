# Phone Notifications

**Purpose:** send TeamHub's notifications (the bell) to phones and computers, even when TeamHub is closed.

Added by Tundra Tech (FTC 26581); not part of upstream TeamHub. See `CUSTOMIZATIONS.md`.

## How people use it

Open the bell. At the top: **Turn on notifications** (per device), **Send a test**, **Turn off**, and on Android
**Install app** (or instructions for Chrome's menu). Everyone gets exactly what their bell gets: mentions, must-read
announcements, task assignments, purchase updates and so on. Chat mentions show the start of the message.

The tab page itself is only for people with **See phone-notification setup** (mentors by default): device counts and
troubleshooting.

## Choosing what you get

In the bell panel, **Choose what you get** lists every kind of notification the enabled tabs send, with **Phone &
bell** (default), **Bell only** or **Off**. Off means the notification isn't created at all for that person. Chat
channels have their own setting (the bell in each channel's header).

## How it works

- `dashboard/pwa.ts` adds a web app manifest (so Chrome offers "Install app") and a service worker that only shows
  push notifications. It caches nothing, so it can never serve an old version of the site.
- `push_register` stores a device's push address and keys (one person per device: signing up on a shared laptop moves
  it to whoever did it last). People can only see and remove their own devices.
- `push_prefs` holds each person's choices; a trigger drops notifications they turned off before they're saved.
- After notifications are inserted, one trigger per statement calls the `push` server function (same address and
  secret as the daily cleanup function). A push problem never stops the notification itself.
- `database/functions/push` makes the site's push keys (VAPID) the first time, keeps the private half in a table the
  website can't read, sends each notification, and forgets devices the browser reports as gone.
- Notification wording lives in the function (`TEXT`). When a tab adds a new notification type, add its text there;
  until then it says "sent you a notification".

## Setup

Turn the tab on with `npm run setup` > Edit, then Review & apply. That installs the `push` function. Nothing else to
configure.

**Free-tier budget:** one tiny row per device; one function call per batch of notifications (Supabase's free plan
includes 500,000 function calls a month).
