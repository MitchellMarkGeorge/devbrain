# MentionMenu

The note editor's "@" menu, 320px wide under the caret, built on the `SlashMenu`'s list: groups of Tasks (their status icon), Notes (the file icon) and Events (their calendar's bar), each item's title then a quiet date or time on the right in 12px `muted-foreground` ("Jun 24", "2h ago", "10:30 AM"). The app does the searching and passes the groups; ↑, ↓ and Enter pick through `handleRef` while the caret stays in the editor.

The quiet text is the menu's `meta` style, as in the link pickers: plain 12px text, not spaced like a shortcut, brighter on the highlighted row. The app gives a task its due date, a note when it last changed, and an event its day ("Tue, Jun 23").

A repeating event is listed as its meetings around now, the next and then the one before, each a row of its own: the series' title with that meeting's day on the right, as a link picker draws it. Picking one mentions that meeting (its item's `originalStart`, which the link names). The `Meetings` story shows it.

Its list is the `SlashMenu`'s: options in named groups with no separator in the listbox, and with nothing found ("No results") no listbox, the text a `status`.
