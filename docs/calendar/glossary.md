# Calendar glossary

The words DevBrain's calendar code and design notes use for events, and what each means. Code,
comments and docs use these terms. The UI may say "meeting" for an occurrence; nothing else
should.

## Terms

| Term               | Means                                                                                                                                                                                                                                                                                                                                  | Not to be called                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Event**          | Anything on the calendar: a one-off, a series or an override. One row of `events`.                                                                                                                                                                                                                                                     |                                                                           |
| **One-off**        | An event that doesn't repeat (`recurrenceRule` null, no `seriesId`).                                                                                                                                                                                                                                                                   | single event                                                              |
| **Series**         | A repeating event: one row with a `recurrenceRule`, its `startAt` the first occurrence's.                                                                                                                                                                                                                                              | master, repeating event (in code), recurring event                        |
| **Occurrence**     | One time a series happens, at a start its rule makes. Most have no row: the calendar expands them from the rule.                                                                                                                                                                                                                       | meeting (outside UI copy), instance (that is wider, below)                |
| **Original start** | The start the rule gave an occurrence, which moving it never changes (`originalStartAt`, `EventRef.originalStart`). A one-off's is the start it was created with. It names an occurrence together with its series. An all-day one's is the name of its day, UTC midnight of its date, not where it is drawn (`src/common/all-day.ts`). | occurrence start, slot (in new code)                                      |
| **Override**       | An occurrence that was moved or edited, so it has a row of its own: `seriesId` names its series and `originalStartAt` its original start. The series still has it; it is drawn from its own row, at its own time, with its own fields.                                                                                                 | occurrence row, a meeting's row, edited meeting, exception, moved meeting |
| **Cancelled**      | An occurrence the series no longer has: its original start is in `event_exceptions` (deleted with "This event", or cancelled in Google). An override that sync removed counts as cancelled too.                                                                                                                                        | exception, exdate (alone)                                                 |
| **Removed**        | An event sync took away (cancelled or deleted in Google, a full pass didn't list it, its calendar unticked), kept because a note or task links to it: its link's state is `removed`. Not on the calendar. The UI calls it "Cancelled".                                                                                                 | deleted (that is DevBrain's own delete, which keeps nothing)              |
| **Instance**       | What a note or task link points at: a one-off, or one occurrence of a series. Named by an `EventRef` (`eventId`, `originalStart`): the series and the occurrence's original start, never an override's own id.                                                                                                                         |                                                                           |
| **exdates**        | FullCalendar's list of starts not to draw from a series' rule: its cancelled occurrences **and** its overrides (drawn from their own rows instead). Only for drawing; to tell the two apart use `overrideStarts`.                                                                                                                      |                                                                           |
| **overrideStarts** | On a series, the original starts of its overrides still on the calendar (not removed). `exdates` minus these is the cancelled occurrences (`cancelledStarts` in `src/common/occurrences.ts`).                                                                                                                                          | meetingRowStarts (its name before this glossary)                          |

## Examples

A weekly 1:1, a series on Tuesdays at 10:30.

- **Jun 16, unchanged:** an occurrence with no row, drawn from the rule. A task linked to it holds
  the series and Jun 16 10:30.
- **Jun 23, moved to Wednesday 2:00:** an override. Its row has `seriesId` = the series and
  `originalStartAt` = Jun 23 10:30. It is in the series' `exdates` (don't draw it Tuesday) and in
  `overrideStarts` (the series still has it). A task linked to it still holds the series and Jun 23
  10:30, as before it moved.
- **Jun 30, deleted with "This event":** cancelled. Jun 30 10:30 is in `event_exceptions`, so in
  `exdates` but not in `overrideStarts`.
- **Picking the series on Jun 23** links Jun 23's occurrence, the override: `occurrenceToLink` skips
  only cancelled starts.
