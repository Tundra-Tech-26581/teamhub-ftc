# Chat

**Purpose:** open team discussion in shared channels that every mentor can read.

This tab was added by Tundra Tech (FTC 26581) to replace a Google Chat space that couldn't be moderated. It is not
part of upstream TeamHub. See `CUSTOMIZATIONS.md` at the repository root.

## Youth protection

Upstream TeamHub has no chat on purpose. This tab keeps the reasons for that rule:

- **No direct messages, group DMs or private channels.** Every channel can be read by everyone in its team or
  program, mentors included. The database enforces this, not just the screens.
- **Nothing really disappears.** Deleting a message shows "Message deleted" to everyone, and editing shows "(edited)".
  The original text is kept in a record only people with **See deleted and edited messages** (mentors by default) can
  read. Nobody can change or delete that record from the website.
- **Channels are archived, never deleted**, so old conversations stay on record.
- **Reports** go to everyone who can moderate that team, as a notification.

## Features

- Channels for the whole program or one team. "Moderators only" channels work like an announcements feed.
- Replies, editing your own messages, pinned messages, formatting, emoji, reactions, @mentions and typing indicators.
- Live updates (Supabase Realtime) while a channel is open. Unread dots are tracked on each device, so they add no
  database rows.
- Moderation: delete any message, pin, close reports, and mute someone for 10 minutes to a week. Captains can't mute
  mentors.

## Getting around

- **Overview** (top of the channel list, and the page Chat opens on): unread channels with counts and **Mark all read**,
  messages that mention you (last two weeks), the latest activity everywhere, pinned messages, and today's numbers.
  Read state is per device (`teamhub-seen:chat:<channel>` in local storage), like the unread dots.
- A red **New** line marks where you left off, and the channel opens there when there's more than a screen to catch up
  on. Scrolled up? **Jump to latest** shows how many messages arrived meanwhile.
- Messages you send appear at once (faded, "Sending…") and are put back in the box if sending fails.
- Unsent text is kept per channel on this device (a pencil shows in the channel list). Press **Up** in an empty box to
  edit your last message.
- Phones and tablets: press and hold a message for reactions and actions (reply, edit, copy, pin, report, delete),
  swipe right to reply, and press and hold a reaction to see who reacted.

## Voice and video channels

Drop-in calls like Discord's voice channels: pick **Voice & video** when creating a channel. Anyone who can see the
channel sees who's in the call (under its name in the channel list, and in the Overview) and can join with their
microphone, camera, or both, and share their screen on a computer. While you're in a call, a small bar in the corner
of every page keeps you connected as you use the rest of the hub. Calls are not recorded.

**Youth protection.** Calls happen only in shared channels the whole team can see and join, mentors included. Every
join and leave is kept in the channel's **Recent activity**. With the **Voice calls** setting on
`no_one_on_one` (the default), nobody can join a call that would leave one mentor alone with one student, someone is
removed if two people join at the same moment and that happens, and a call left like that by everyone else leaving
ends. A call also shows a warning while only one mentor is in it with students, because FIRST asks for two adults
whenever adults and students meet online. "Mentor" means an active mentor membership on any team.

**How it works.** Calls run on [LiveKit Cloud](https://livekit.io). The `voice` server function
(`database/functions/voice/`) checks your sign-in and the rule, then gives you a pass for that call only. LiveKit
reports joins and leaves back to the same function (a webhook), which updates who's in each call
(`chat_voice_presence`) and the record (`chat_voice_log`). The website can only read those tables.

**Setting it up (once).**
1. Create a free account at [cloud.livekit.io](https://cloud.livekit.io) and a project (use a team or mentor email).
2. In the project, open **Settings → API keys**, create a key, and copy the **WebSocket URL** (`wss://…livekit.cloud`),
   the **API key** and the **API secret** (shown once).
3. In Supabase, open **Edge Functions → Secrets** and add `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`.
4. Back in LiveKit, open **Settings → Webhooks → Create new webhook**, set the URL to
   `https://<your-project-ref>.supabase.co/functions/v1/voice`, and pick the same key as the **Signing API key**.
5. Run `npm run setup` > Update (or Edit > Review & apply) so the `voice` function is installed.

**Free-plan budget.** LiveKit's free Build plan includes 5,000 participant-minutes a month (one person in a call for
one minute is one minute; five people for an hour is 300), with up to 100 people connected at once. When it runs out,
new calls fail until the next month; nothing is charged. Camera video uses the same minutes as voice.

## Formatting, emoji and reactions

- Formatting works like Discord and Google Chat: `**bold**`, `*italic*` or `_italic_`, `__underline__`,
  `~~strike~~` or `~strike~`, `` `code` ``, ` ```code blocks``` `, `||spoiler||` (hidden until tapped),
  `> quote`, `- list`, `1. list`, `[text](https://link)` and bare links. The **T** button shows a formatting bar;
  Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+E and Ctrl+Shift+X work too. Messages that are only emoji show bigger.
- The renderer (`ui/format.ts`) escapes all HTML first, so a message can never add its own markup or scripts.
- Reactions: anyone who can send messages can react, including in "Moderators only" channels. Hover a message (or tap
  the smiley on a phone) to react; tap a reaction to add or remove yours. Moderators can remove anyone's.
- Emoji are things people choose to send, not interface icons, so they don't go against TeamHub's
  "Lucide icons only" rule for its own buttons.

## Mentions and typing

- Type `@` to pick a person. They get a TeamHub notification (the bell), and the message is highlighted for them.
  Only people who can read the channel are notified; editing a message only notifies people it newly mentions.
- Mentions are stored as `<@person-id>`, so they keep working when someone changes their name. At most 20 people per
  message.
- `@everyone` notifies everyone who can read the channel. Only moderators can use it.
- "Avery is typing…" shows under the messages. It's a small database row per person per channel, updated at most every
  3 seconds while typing and removed on send. It carries no text and follows the same rules as posting (no typing
  indicator for muted people or in channels you can't post in), so it can't be used as a hidden way to message.

## Notification levels

- The bell next to a channel's name sets what you hear about it: **All messages**, **Only @mentions** or **Nothing**
  (which also silences @everyone there and hides its unread dot). Channel managers set each channel's default in its
  settings, for example "All messages" for #announcements; people who haven't chosen follow the default.
- "All messages" creates a `chat.message` notification per message (bell and, with Phone Notifications, phone). Someone
  mentioned in a message only gets the mention.
- **No notifications for what you're watching.** While a channel is on screen (tab visible and focused), the app tells
  the server every 20 seconds (`chat_set_viewing`, table `chat_viewing`), and a trigger on `notifications` drops
  `chat.message` and `chat.mention` notifications for messages in that channel, so there is no bell entry or phone
  notification. It stops when you leave the channel, switch apps or lock the screen, and expires after 45 seconds if
  the app goes away without saying so. Nobody can read `chat_viewing` from the website. Reports are never skipped.
- Opening a channel marks its chat notifications read (`chat_mark_read`) and clears them from the phone's tray.

## Sharing hub items

- Type `#` (or use the link button) to search the whole hub, the same search as Ctrl+K, and pick a part, event,
  checklist, task, photo album and so on. It shows in the message as a chip that links to the item.
- Chips load with each reader's own permissions: anyone who can't see the item gets "Unavailable item", so sharing
  never leaks anything. Titles stay current if the item is renamed.
- Stored as `<#tab:type:id>` (the same item references TeamHub uses for comments and notifications). Chat never imports
  another tab; it only uses each tab's search and item registry.
- Tabs without search (Batteries, Attendance, Events, Scouting, Paperwork) can't be picked yet; paste a link instead.

## Announcements feed (Announcements + Chat)

When both tabs are on, a channel's settings have **Post new announcements here** (channel managers only). New
announcements are posted there by their author, with a chip linking to the announcement, so the team can discuss them.
A team-only announcement only goes to that team's channels, never to a program-wide one. If chat can't take the
message (blocked word, archived channel), the announcement is still posted. Code: `tabs/integrations/announcements+chat/`.

## Pictures

- Up to 4 pictures per message: tap the picture button, paste a screenshot (Ctrl+V) or drop files on the message box.
- Pictures are compressed in the browser to WebP, at most 1600 px and 400 KB, with location data removed.
- They're stored in the private `chat` bucket and shown through links that expire after an hour.
- Deleting a message hides its pictures too; the files are kept in the mentors' record. Nobody can delete chat
  pictures from the website except admins (Admin > Storage), so the record stays complete.
- Uploads pause automatically when file storage is almost full.

## Spam protection and filters

- **Rate limit:** each person can send up to 10 messages a minute (a setting). Moderators have no limit.
- **Repeats:** the same person can't send the same text again within 2 minutes (a setting, on by default).
- **Word filters:** moderators add words or phrases in Moderation > Filters, for the whole program or one team.
  **Block** stops the message and asks the person to reword it. **Flag** lets it through and opens a report. Matching
  is whole-word, ignores capitals and extra spaces, and undoes simple swaps (`0`→o, `1`→i, `3`→e, `4`→a, `5`/`$`→s,
  `7`→t, `@`→a). Only moderators can see the list.
- The database enforces all three, so they can't be skipped by changing the website.
- Blocked messages are never saved, so they don't appear in the mentors' record.

Change the limits with `npm run setup` > Edit > Chat.

**Not for:** messages everyone must read (Announcements), votes (Polls), things someone has to do (Tasks), CAD files
or big documents (use the Links page or your Drive), photo albums (Media).

**Permissions:** send messages (everyone), moderate (Captains, Mentors), manage channels (Captains, Mentors), see
deleted and edited messages (Mentors). Change them with `npm run setup` > Edit.

## Free-tier budget

Text is tiny (up to 4,000 characters a message; 500 messages a week is well under 50 MB a season). Pictures are the
big cost: each is at most 400 KB, so 1,000 pictures use up to 400 MB of the free plan's 1 GB of file storage. Admin > Storage shows usage.
Realtime uses one connection per open Chat tab.

## Read receipts and status (Tundra Tech customization)

- **Read receipts:** small faces under the last message each person has had on screen, and **Seen by** in a
  message's menu. Everyone who can see the channel sees how far others have read. A message counts as seen only once
  it has been on someone's screen while TeamHub was in front of them.
- **Status:** at the bottom of the menu: **Online**, **Do not disturb** (people see you're busy; with Phone
  Notifications on, phone notifications pause while the bell still fills up) or **Invisible** (you look offline and
  nobody sees where you are). Offline is automatic when TeamHub isn't open.
- **Who's where:** small faces beside each tab in the menu, and an "Online now" list. Everyone signed in sees who's
  online and which tab they're in, never what's open inside it. Only the current status and tab are stored, no history.

