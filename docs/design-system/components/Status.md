# Status

How an integration or one of its accounts is doing, at a row's end: a 6px dot in its tone's colour
and a few words, 12px, tabular, on one line.

| `tone`      | Dot                  | Words              | For                                |
| ----------- | -------------------- | ------------------ | ---------------------------------- |
| `ok`        | `health-on-track`    | `muted-foreground` | "Synced 3 min ago"                 |
| `attention` | `warning`            | `warning`          | "Signed out", "Key rejected"       |
| `error`     | `health-off-track`   | `danger`           | "Can’t reach Linear": it's failing |
| `off`       | `status-not-started` | `muted-foreground` | "Off": turned off                  |

Only what needs you takes colour in its words; the rest stays quiet. A row that needs you also
carries its fix (`IntegrationRow`'s and `AccountRow`'s `action`).

**Motion:** none.

**Base UI:** No Base UI part.
