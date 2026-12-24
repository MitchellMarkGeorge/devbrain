# MentionMenu

The note editor's "@" menu, 320px wide under the caret, built on the `SlashMenu`'s list: groups of Tasks (their status icon), Notes (the file icon) and Events (their calendar's bar), each item's title then a quiet date or time on the right in 12px `muted-foreground` ("Jun 24", "2h ago", "10:30 AM"). The app does the searching and passes the groups; ↑, ↓ and Enter pick through `handleRef` while the caret stays in the editor.

The quiet text is the menu's `meta` style, as in the link pickers: plain 12px text, not spaced like a shortcut, brighter on the highlighted row. The app gives a task its due date, a note when it last changed, and an event its day ("Tue, Jun 23").

A repeating event is listed as its meetings around now, the next and then the one before, each a row of its own: the series' title with that meeting's day on the right, as a link picker draws it. Picking one mentions that meeting (its item's `originalStart`, which the link names). The `Meetings` story shows it.

**Create note.** Given `createNote` (what was typed, as a title), a last row offers to make it: a plus, then Create note “New idea”, under a separator and with no group label (its group is named "Create" for a screen reader). Picking it calls `onCreateNote` with the title; the app makes the note and links it. The first match stays highlighted, so Enter never makes a note while something matches unless ↓ or the pointer chose the row; a highlight on the row is let go when the title changes, so it doesn't stay there as new matches arrive. The `CreateNote` story shows it.

**Nothing to list.** The quiet `empty` text, in 13px `muted-foreground`: before a query, what to type ("Type to search tasks, notes and events", or the one kind the slash menu opened it for: "Type to search notes"); after one, "Nothing matches" (the default; "No notes match" for one kind), in the link pickers' words. With `createNote` the text sits above the Create note row, which is then the only row and highlighted (`NothingMatches`); without it the text is all there is (`NothingMatchesWithoutCreate`). The menu never closes itself for lack of matches: the editor closes it on Escape, a press outside, or when what is typed has stopped being a query (docs/editor.md).

Its list is the `SlashMenu`'s: options in named groups with no separator in the listbox, and with nothing found no listbox, the text a `status`. Above the Create note row the text is a `status` too, outside the listbox, which holds options and groups alone.
