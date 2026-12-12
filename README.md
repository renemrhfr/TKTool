# TKTool

A personal team coordination tool for an engineering team lead. It tracks
todos, 1:1s, team meetings, capacity planning, and per-person growth signals
in one place. I built it for myself, use it daily, and open-sourced it because
it turned out more useful than expected — not because it wants to be a product.

The UI is in German. So is the data model in places (`werktage`, `allokiert`,
`supportMonate`). Historically grown, not going to change.

## Screenshots

All screenshots use made-up people and tickets (see [Regenerating the
screenshots](#regenerating-the-screenshots)).

![Übersicht](screenshots/dashboard.png)
*Übersicht: one inbox for signals and todos, the team as a key bar, everything keyboard-first*

![Teamboard](screenshots/planner.png)
*Teamboard: who works on what, since when, what waits in review — straight from Jira, no dates to maintain*

![1:1](screenshots/one-on-one.png)
*A 1:1 in focus: the conversation on the left, push, carryover and current work on the right*

![Standup](screenshots/standup.png)
*Standup: your points on top, then the round person by person (j/k), context on the right*

![Wochenabschluss](screenshots/weekly.png)
*Weekly review: what got done, what's stuck, which gaps per person*

![Tagesabschluss](screenshots/shutdown.png)
*Daily shutdown: every thought from the brain dump gets a place, or is let go*

![Team](screenshots/team.png)
*People sheet (`c`): your team with open points per person, `←`/`→` switches to contacts*

![Themes](screenshots/themes.png)
*Themes change palette, keycaps and selection; the layout stays the same*

## Core concepts

### One JSON file, your folder

All data lives in a single `tktool-data.json` in a directory *you* pick via
the File System Access API. The directory handle is persisted in IndexedDB,
so you pick once. No backend, no accounts, no cloud — put the folder in
whatever sync you already trust (or none). The reasoning: this is personal
data about real people; the least surprising storage model is a file the
user can see, diff, and delete.

### Backups and cleanup

Backups are byte copies of `tktool-data.json` written into a `backups/`
subfolder of the same directory — no second directory picker, nothing in the
Downloads folder. One is written automatically once a day (`lastBackupAt`
lives in the data file, so a second instance doesn't write its own). The
automatic one can be switched off in the settings menu; that flag lives in
the data file too, because it describes the folder ("this one gets backed
up"), not the machine you happen to be sitting at. Manual backups keep
working either way.

Pruning is per reason, because the three kinds are worth different things: 7
daily ones, 2 manual, 5 from cleanup runs. A backup is a full snapshot, not a
delta — restoring a month-old one costs a month of work, so for the daily
copies a short rolling window is enough. And since a copy is only written
when the app is opened, 7 of them span your last seven *active* days, not
seven calendar days. The cleanup backups are the only remaining copy of what
cleanup deleted, so daily copies must not push them out. The counts are kept
deliberately low: every copy is the size of the whole data file, so the
backup folder costs several times what cleanup ever frees.

Cleanup is *not* a disk-space feature, despite how it looks. The data file is
tens of kilobytes and would be a few hundred after a decade; the backup
folder alone costs more than cleanup will ever free. What it actually buys is
that finished work stops turning up in search, lists and exports — and that
every view keeps rendering off a small array.

It has a retention per category, because they age differently: done todos 4
months, planning blocks 3, markers 12, meetings 24, wins never (opt-in).
Notes, people, focuses and month reviews are never touched. Your choice is
remembered in the data file. A backup is always written first.

The content goes immediately; what survives is a ~140-byte tombstone so a
stale copy on another device can't resurrect the entry. Which is why the
data file also keeps a small device registry (`{id, label, lastSeenAt}` per
device, updated on load). Once every active device has loaded the file after
a deletion, its tombstone is provably in every local cache and gets dropped
automatically — with two machines that means "open the other one once". The
90-day grace period is only the fallback for devices that never come back; a
device unseen for 90 days is considered retired and stops blocking.

Deleting entries is *only* ever triggered from the cleanup dialog. What runs
on its own after a load is: the device check-in, dropping tombstones that
every device has confirmed, and the daily backup.

The registry pays for itself twice over: `changeId` already encodes the
writing device (`<deviceId>:<ts>:<seq>`), so a concurrent edit merged in from
the other machine can name its source ("Änderung von windows · a1b2
übernommen") instead of the anonymous "external change merged", and the
settings menu lists who shares the folder and when they last synced.

### Teamboard instead of a planner

There used to be a planner with date-range blocks per person. It answered
"who works on what" well, but every block had an end date that had to be
dragged along whenever someone wasn't done yet — maintenance that felt like
micromanagement and was mostly skipped. The Teamboard replaces it and
stores no dates for work at all.

One column per person, one card per Jira *Auftrag* (the ticket a person's
subtasks hang under, or the ticket itself if it has no parent). Ten subtasks
on the same Auftrag are one card, "1 in Arbeit". The state is read from the
Jira snapshot:

- **In Arbeit**: the Auftrag is in one of the configured work statuses (e.g.
  "In Umsetzung", set in the Jira import dialog; without a setting Jira's
  "in progress" category counts) and the person has open subtasks on it.
- **Wartet**: everything the person still has open on it sits in a handover
  status (Review, QA).
- **Als Nächstes**: assigned, but the Auftrag isn't in a work status yet.

What replaces the end date is age: "seit 12 Tagen" counts from the moment
the Auftrag entered a work status. Jira only reports when the status
*category* changed, so the snapshot remembers the first import in which an
Auftrag was in work (`workSince` in `jira-tickets.json`). From three
Aufträge in parallel the person's bar turns red, from ten days a card turns
yellow. Hovering a card lists its open subtasks and the latest standup
updates. A click opens a small dialog to enter a status note, mark the Auftrag as blocked and see its history; the ticket number (or Ctrl/⌘-click on the card) opens Jira.

What Jira doesn't know — standup updates and "blockiert seit" — is stored per
person and Auftrag. Technically that is a block without dates, so syncing,
merging and the updates recorded in the planner era carry over unchanged.

The only dates left are real ones. Absences keep their span. Markers are
either a Code Freeze or a Release and belong to a Jira *Fix Version*; the
release date can also come from Jira itself. A slim timeline at the top
shows eight weeks with markers and absences and pages ahead four weeks at a
time, so a freeze six weeks out is one click away. A card carries its Fix Version
as a badge that turns yellow five workdays before the freeze and red when
the freeze has passed and the work is still open. People can be flagged for
support duty per month (`supportMonate`), shown as a SUP badge.

Below the timeline an **Abwesend** row shows every absence in the window as
a bar with name and reason ("Lena · Urlaub") in the person's colour;
overlapping absences stack. Days where 30 % of the team is away get a yellow
background, from half a red one. One click folds it out into a row per
person with absences and support months on the same axis, like the old
planner, so "who is here all of December" is answered at a glance. Each
person has a configurable colour (person form), also used for the avatar;
without a choice it is derived from the id. The marker summary groups by
Fix Version ("26.04.00.0 Freeze in 7 Werktagen · Release in 10 · 3 Aufträge
offen"), since freeze and release of one version concern the same tickets.

**Merge requests** get their own line on the Auftrag card: a merge icon,
then always both states, each with its word so nothing is ambiguous —
"Review ✓" / "Review offen" (yellow once it waits `GITLAB_STALE_DAYS`) /
"Draft", and "Pipeline ✓" / "Pipeline ✕" / "Pipeline läuft". A click opens
GitLab. The match is the Jira key in the MR title or source branch
(`feature/pol-401-sso` works), so no name mapping is needed for that. MRs
without a key show up as "MR ohne Ticket" at the bottom of the author's
column — that needs the author's GitLab username, because people are named
differently in GitLab and Jira. The field `gitlabUsername` on the person is
set in the person form or in one go via "GitLab-User zuordnen" in the
Teamboard toolbar, which appears when open MRs come from unmapped authors and
suggests matches by name. Older profiles fall back to the username in their
GitLab MR link.

### Jira and GitLab freshness

At the right end of the Übersicht's bottom status line, one button each for
Jira and GitLab shows how old the last import is and opens the import. It
turns yellow after eight hours, because the cards then show an old state.
The same blue Jira and orange GitLab buttons, with the same icons, open a
person's Jira dashboard and MRs wherever a person is shown. Monatsrückblicke
live in the impact sheet (`i`).

### Übersicht: one inbox, keyboard first

The Übersicht is a tool, not a dashboard. It is one list to work down to
zero: first the signals ("Braucht dich"), then your todos due today, then
what waits on others. Each signal has a short code and a glyph besides its
colour (`‼ BLK` blocked, `‼ WIP` three or more Aufträge in parallel, `‼ REL`
freeze or release passed, `! ALT` long in progress, `! STL` tickets without
movement, `! MR` no review, `! CI` red pipeline, `! UNA` merged without
approval). Thresholds live in `TRIAGE_RULES` in `js/triage.js`.

Everything works from the keyboard: `j`/`k` move, `J`/`K` jump to the next
or previous group, `Enter` opens the ticket
or MR, `e` marks seen (or done), `s`/`S` snoozes to tomorrow/next week, `t`
turns a signal into a todo, `d` hands it to someone as "Warte auf" with a
deadline, `n` records that you followed up (urgiert), `b` resolves a blocker,
`p` notes a point for the next 1:1, `u` undoes, `?` shows all keys. A
short briefing above the list shows the next 1:1 (`M` opens it), who is away
before the release and the next freeze. In the status line every key is also
a button. Every key
means exactly one thing, whatever is open. A seen
signal comes back when it gets worse: yellow turns red at twice its
threshold, a blocker every further week, WIP with every extra Auftrag.

Capturing is one line instead of a form: the space bar is the leader, then
`t` todo, `w` Warte auf, `h` highlight, `c` concern, `p` 1:1 point, with
`@person`, `!fr` (just a date)
and `!!fr` (hard deadline) in the text. The big capture dialog (Ctrl+K) is
still there for everything else.

The team is a bar of chips above the list; `1`–`9` opens a person's work in
full width. Everything that used to sit below is one key away and works on
every page: `v` who is here when (a three-week grid; enter an absence with
`@lena 22.12.-2.1. Urlaub`, with live preview), `o` all open todos, `m`
meetings and events, `r` merge requests, `z` release radar, `i` impact and monthly focus, `q`
links, `c` contacts (type to find, `Enter` creates a new one) and `,`
settings. They are tabs of one sheet; `Tab` switches between them.

### No sidebar: the Übersicht is the home screen

There is no navigation bar. The Übersicht is where you start: a command line
on top lists every key (sheets, pages, `,` settings, `?` help, `␣` capture),
the team chips below it, actions and sync status in a line at the bottom.
Everything
except the Teamboard opens as one sheet over it with a shared tab row:
`v o m r z i q ,` for the quick sheets, `c` for people (your team first, `←`/`→` switches to contacts; type to find, `Enter` opens the person, `Esc` goes back), `N`
notes, `F` daily shutdown and `W` weekly review. The task archive (months,
export) hangs off the todo sheet `o`. `Tab` walks through all of them, `Esc` closes. Only `B`
(Teamboard) is a full page, because it needs the width. Meetings are a
keyboard list (`m`): today, upcoming, undated, the last 30 days; `/` searches
all of them, `Enter` opens one, `Esc` goes back to the list. `/` outside a
sheet finds pages and sheets by name too. Transitions are short (under
150 ms) and off with `prefers-reduced-motion`.

### Meetings in focus

An open 1:1 or standup takes the full width; `Esc` goes back to the list.
The same capture line sits on top: `f` follow-up (your todo, linked to the
meeting and person), `w` Warte auf (the person delivers, deadline in two
working days), and in a 1:1 `h`/`c` for a highlight or concern. `p` adds a
prep point, `n` jumps into the notes. A 1:1 shows the push direction, what
to carry over and what the person works on beside the conversation. In a
standup `j`/`k` walks the round person by person, `Enter` types the update,
and `!!` at the start of an update marks the Auftrag as blocked.

A plain meeting (not 1:1, not team or standup) can pull in what's already
open. `@` adds a person, from the team or the contacts (typing a new name
creates a contact), and the meeting lists every open todo and Warte auf
with them: think the 1:1 with your own boss, kept as a contact. `#` attaches
existing todos for a topic meeting (also in team meetings); the todo keeps
its origin, the meeting only references it. With exactly one person in the
meeting, captured follow-ups default to them. A new meeting of the same
series (same title) inherits the people and the still-open todos.

### Release radar

`z` shows, per upcoming Fix Version, what still stands between the team and
the code freeze. The dates come from Jira (`releaseDate`) and from Freeze or
Release events linked to the version. Every open Auftrag with that version
gets one line, sorted by risk: `BLK` blocked, `NEU` not started although the
freeze is close, `CI` red pipeline, `MR` merge request without approval,
`WEG` someone working on it is away before the freeze, `REL` the date has
passed and it is still open. MRs and absences only count from ten working
days before the freeze; six weeks ahead an open MR is normal. The right
column lists who is away until the release and whether it falls before the
freeze, plus who has support that month. `Enter` opens the Auftrag,
`Shift+Enter` Jira. Five working days before the freeze, a `FRZ` line in
„Braucht dich“ sums it up and `Enter` jumps into the radar.

### Merge requests

The Übersicht shows a GitLab group's merge requests: the open ones, oldest
first, and what was merged in the last seven days. A merge without an
approval is red; an approval from the author doesn't count. An open MR
that has waited five days without one turns yellow. Only MRs into the
configured target branches count (default `develop`, `*` as wildcard, e.g.
`release/*`), and whole projects can be hidden; both live in the import
dialog and are stored in the data file, so they hold on every device.

It is fetched like Jira: the app runs under `file://`, so CORS blocks any
request to a self-managed GitLab. The import dialog (settings `,` → GitLab-Import,
or the GitLab button in the Übersicht status line) opens one GraphQL
query in a browser tab where you are logged in; you copy the JSON and paste
it back. GraphQL rather than
REST because the REST list has no approvals — that would be one request per
MR. GitLab allows `GET /api/graphql` for read-only queries with the session
cookie. The snapshot lands in `gitlab-mrs.json` next to the data file.
The round arrow button next to Jira and GitLab is the quick import: it
opens the Jira query, you paste, `Enter`, and it moves on to GitLab.

### 1:1 carryover

When opening a 1:1, the tool computes what to talk about: open follow-ups
from earlier meetings, open todos assigned to the person, and growth signals
recorded since the *previous* 1:1 with that person. Nothing is copied or
stored — it's derived at render time from the items that already exist.
This is the feature the tool exists for: never walking into a 1:1 without
context, and never maintaining a separate "agenda" document that drifts.

What isn't an item yet — a thinly reviewed PR, an observation worth raising
but not worth a message today — goes straight into the next 1:1's
preparation, with `p` on the Übersicht (`@jonas PR-Größe ansprechen`) or on a
selected signal. If no 1:1 exists, an undated one is created, which the
person's panel then shows as "nicht terminiert". Each point
carries the date it was noted: feedback loses weight with age, and a point
that's two weeks old is a sign it should have been raised sooner.

### Weekly review

Friday to Sunday, the tab row shows a "Wochenabschluss" (`W`): Jira Aufträge the
team resolved this week, todos done, wins, meetings held; what's overdue or
has been waiting for more than a week; and per person, the gaps that don't
announce themselves — no 1:1 in two weeks, no journal entry in 30 days,
three or more Aufträge in parallel, something blocked. It
maintains nothing of its own: "done this week" comes from the per-field sync
timestamps, resolved tickets from the regular Jira import (which also asks
for the team's Aufträge resolved in the last 7 days). Exports as Markdown.

### Daily shutdown

From noon on, the tab row shows a "Tagesabschluss" (`F`): a five-minute ritual to
stop carrying work home. First a brain dump, one line per thought, with a
soft timer and a few prompts. Then every thought gets a place in structures
that already exist: a todo for the next workday (the default), a point for
the next 1:1 when it mentions `@Name` (typing `@` suggests team members), the
backlog, or "Loslassen", which stores nothing. Todos due today that are still
open can be marked done or moved to tomorrow in the same pass. An optional
"what went well" line becomes a win, or a highlight in that person's journal
when it mentions someone. There is deliberately no separate inbox: a list of
"things to look at tomorrow" would just be one more thing to process. The
unsent brain dump survives a reload until the day ends.

### Standup round

A team meeting shows one row per participant with the Aufträge they're on
— taken from Jira, not typed — and the next freeze and release above it. What gets typed is the
state ("hängt an …"), and it's stored per person and Auftrag as a dated update, plus a
`blockedSince` when someone is stuck. That puts it back in front of you in
the Teamboard card tooltip and at the next standup ("zuletzt 12.10.: …", "blockiert
seit …"), which is what makes "stuck for three standups" visible. Anything
not tied to an Auftrag stays as a per-person note on the meeting.

A meeting has exactly one kind — meeting, team or standup — rather than two
checkboxes that would allow "a standup that isn't a team meeting". Team
meetings (workshops) get the attendance list; only standups get the round.
"+ Standup" opens today's standup or creates it with everyone who isn't
absent already ticked.

### Growth signals

Highlights and concerns are logged per person as dated items. A rolling
30-day window aggregates them into a simple signal per team member, and
monthly reviews summarize them per month. The point is trend over incident:
one concern is a Tuesday, three in a month is a conversation.

### Person dossiers

Each team member can be exported as a Markdown dossier for a chosen date
range. It combines their highlights and concerns, assigned done and open
items, 1:1 notes, and planning blocks. The summary also lists months without
any person-specific entry, making documentation gaps visible before an annual
review.

### Sudo mode

Sensitive content — growth journal, personal notes, development direction —
is hidden behind a toggle (`Cmd/Ctrl+Shift+S`). This exists for exactly one
scenario: screen sharing. The rest of the tool is safe to project in a team
meeting; sudo mode keeps it that way.

## Design philosophy

Calm and dense rather than decorative: no sidebar, one home screen, one
key per place, one page per view with its title and create actions in the
header, a sans-serif UI with tabular numbers so dates and counts line up in
columns. The tool should read like an instrument you operate every day, not
a SaaS landing page that happens to store data.

There are eight themes (Mica, Glas, Glas Nacht, Glas Düne, Glas Fjord,
Hyrule, Starfox, Matrix). They borrow a mood, never a logo or an asset: each has its
own palette. A theme is mostly a palette plus keycaps and the selection
style. Form, spacing and layout live once in `styles.css`; a theme file sets
colors and at most a background or an effect. That split keeps themes cheap:
a layout change lands once, and no theme can break the layout.

## Running it

Open in a Chromium-based browser. The File System Access API
(`showDirectoryPicker`) is not available in Firefox or Safari. No build
step, no dependencies, nothing to install.

On first launch you pick a data directory; `tktool-data.json` is created
there.

For the easiest download, use `TKTool.html` from the repository root. It contains
the app's HTML, CSS, and JavaScript in one file and is refreshed with each update i push.

## Architecture decisions

- **Vanilla JS, zero dependencies.** `index.html`, `styles.css` (plus one
  CSS file per theme), and one JS file per view/domain under `js/`, loaded
  as plain script tags in dependency order. No modules, no build — it works
  opened straight from the filesystem. Nothing to update, nothing that
  breaks in five years.
- **Full re-render on navigation.** Every view change rebuilds its DOM via
  `innerHTML`. At this data size (one team, one year) it's instant, and it
  removes an entire class of state-sync bugs.
- **Derived over stored.** Capacity, carryover, signals, and activity
  summaries are computed from raw items at render time. Stored aggregates
  go stale; computed ones don't.
- **Shared global scope across JS files.** The split into `js/data.js`,
  `js/helpers.js`, view files, and `js/ui.js` is for navigability, not
  encapsulation — everything is still global, and inline `onclick` handlers
  depend on that. Load order matters: data and helpers first, init last.
- **Keyboard-first capture.** `Ctrl+K` captures an item from anywhere.
  Inside the capture, `Alt+1/2/3` jumps to Todo / Teamentwicklung / Meeting
  and pressing `Ctrl+K` again cycles through them without losing the text.
  Friction at capture time is the main reason tracking tools die.

## Non-goals

- Not a Jira/Linear replacement — no sprints, no estimates, no workflow.
- Not multi-tenant, not collaborative, no auth. One user, one file.
- Not mobile-first. It's used on a desktop, next to a calendar.
- Not configurable. Item types, block types, and views encode how I work;
  fork it if you work differently.

## Regenerating the screenshots

```
node scripts/screenshots.js            # all of them
node scripts/screenshots.js planner    # just one
```

`scripts/screenshot-mock-data.js` writes an invented team, Jira and GitLab snapshots and
history relative to a fixed date (`MOCK_TODAY`, default 2026-10-02, a Friday
so the Wochenabschluss shows up). `scripts/screenshots.js` opens `index.html`
in Playwright's Chromium with an in-memory stand-in for the data folder, the
clock frozen on that date, and writes the PNGs into `screenshots/`. Needs
Playwright with Chromium installed; nothing else in the repo depends on it.
