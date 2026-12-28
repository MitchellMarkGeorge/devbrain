---
title: Google Calendar
description: 'Connect Google Calendar to DevBrain with read-only access: choosing calendars, which events sync, meeting notes on them, and reconnecting.'
---

Connect Google Calendar, and the events of the calendars you choose appear in DevBrain's
[calendar](/docs/calendar/) beside your own, ready for meeting notes and follow-up tasks. DevBrain
asks Google for **read-only** access: it can't change your calendars, and nothing you do in
DevBrain is sent to Google. See [how sync works](/docs/integrations/#how-sync-works).

## Connecting

1. In DevBrain, open **Settings › Integrations** and choose **Google Calendar**, then **Connect Google Calendar**
   (or **Add another account** when an account is already connected).
2. Google's sign-in page opens in your **web browser**, and DevBrain shows "Continue in your
   browser…".
3. Sign in, and allow DevBrain to see your calendars and their events. Google may show a tick box
   for each; leave both ticked.
4. The browser tab says "Finishing the connection…", then "You're signed in", and you can close
   it. Back in DevBrain, the account is connected and the first sync starts.

If you don't finish within five minutes, or choose **Cancel**, nothing is connected; try again
when you're ready. If either permission was left unticked, nothing is connected either: the browser
tab says "Permission not granted", DevBrain says it needs to see your calendars and their events,
and **Try again** opens Google's page again.
You can connect several Google accounts, such as a work one and a personal one.

The sign-in is stored encrypted with your computer's keychain. DevBrain signs in through your own
browser, so it never sees your Google password.

## Choosing calendars

At first, only your **primary** calendar syncs. Google Calendar's page in **Settings ›
Integrations** lists the account's calendars under **Calendars**, its own first (marked
**Primary**), each with its colour and a switch. Turn one on to bring its events into DevBrain; each
change saves at once and starts a sync. With several Google accounts, each has its own list.

Calendars you leave off, and any new ones added to your Google account later, stay in Google until
you turn them on. Turning a calendar off removes its events from DevBrain at the next sync.

Under **In DevBrain**, **Show tasks on the calendar** sets whether this workspace's calendar shows
your tasks with a due date on their day, beside the events.

To hide a synced calendar for a while without unticking it, use the calendar page's
[Filter](/docs/calendar/#which-calendars-show).

## What comes in

- Events from **30 days ago onward**, with no limit into the future. Earlier events load when you go
  back to them in the calendar.
- Regular events, **focus time**, **out of office**, and events Gmail adds. Working-location and
  birthday events are left out.
- Each event's title, times, repeat, location, meeting link and description, in its calendar's
  colour.
- Your **response**: events you've declined are shown faded, and ones you answered "maybe" have a
  dashed edge.

## What you can do with them in DevBrain

Google events are read-only, with a **Google Calendar** badge. Their sheet shows your **Response**
(Going, Maybe, Not going or Not answered); change it, or the event, in Google Calendar (**Open in
Google Calendar**). You can't delete them in DevBrain.

You can still:

- start a [meeting note](/docs/calendar/#meeting-notes), and link tasks to the event;
- join the meeting from its **Join** button, and find the event in [search](/docs/search/).

If a meeting you've written a note for or linked a task to is cancelled in Google, DevBrain keeps it
hidden from the calendar, so the note and the tasks keep their link.

## Reconnecting

If the sign-in stops working (you removed DevBrain's access in your Google account, for example,
or it was never allowed to see your events), Google Calendar's row in **Settings › Integrations**
and its account say **Signed out**, and its page says "Google signed DevBrain out". Its events stay
in the calendar. Choose **Reconnect** and sign in again in your browser, leaving both permissions
ticked. Sign in as the same Google account: if you choose
another, the browser tab says "Wrong account" and nothing changes.

You also need to do this after [moving the workspace to another computer](/docs/workspaces/#moving-a-workspace-to-another-computer).

## Disconnecting

**Disconnect…**, in the account's **…** menu, removes its sign-in from your computer, asks Google to revoke
DevBrain's access, and asks what to do with its events: **Keep as local copies** or **Remove
them**. Calendars whose events are kept become local calendars. Connect the same account again
and those calendars and events sync again, as Google has them. See
[Disconnecting](/docs/integrations/#disconnecting).
