# Status

How an integration or one of its accounts is doing, at a row's end: a 6px dot in its tone's colour
and a few words, 12px, tabular, on one line.

| `tone`      | Dot                  | Words              | For                           |
| ----------- | -------------------- | ------------------ | ----------------------------- |
| `ok`        | `health-on-track`    | `muted-foreground` | "Synced 3 min ago"            |
| `attention` | `warning`            | `warning`          | "Signed out", "Couldn’t sync" |
| `off`       | `status-not-started` | `muted-foreground` | "Off": turned off             |

Only what needs you takes colour in its words; the rest stays quiet. There is no red tone: red is
for overdue, today and the now-line, and amber for what needs you. A connection that fails needs
you too, so it is `attention`, its words saying what failed ("Couldn’t sync · Reconnect"). A row that needs you also
carries its fix (`IntegrationRow`'s and `AccountRow`'s `action`).

**Motion:** none.

**Base UI:** No Base UI part.
