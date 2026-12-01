# MentionMenu

The note editor's "@" menu, 320px wide under the caret, built on the `SlashMenu`'s list: groups of Tasks (their status icon), Notes (the file icon) and Events (their calendar's bar), each item's title then a quiet date or time on the right in 12px `subtle-foreground` ("Jun 24", "2h ago", "10:30 AM"). The app does the searching and passes the groups; ↑, ↓ and Enter pick through `handleRef` while the caret stays in the editor.

A repeating event is followed by its occurrences around now (the next and the one before), each a row of its own under the series: "· Tue, Jun 23" in `muted-foreground`, lined up with the series' title and without a glyph of its own, so it reads as one of the series' rows. Picking the series mentions the whole series; picking an occurrence mentions that one (its item's `occurrence`, whose `originalStart` the link names). The `Occurrences` story shows it.
