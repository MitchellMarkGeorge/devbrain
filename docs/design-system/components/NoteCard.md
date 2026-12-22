# NoteCard

A note as a card, drawn from core's `NoteListItem` as it is (`note`, typed `NoteCardData`). A card holds something, so it is a rectangle: the field's fill (`field-fill`) with the control's edge (`control-edge`, as an inset shadow) and its soft drop (`shadow-control`), 12px corners (`radius-xl`) and 12px padding. Pointing at it, or opening its right-click menu, lifts the edge to `control-edge-hover`; keyboard focus adds the focus ring (2px of the panel, then 2px of `focus-ring`).

- **Inside, top to bottom, 6px apart:** the 14px file icon in `muted-foreground` and the title (13px medium `foreground-strong`; "Untitled" when it has none); up to three lines of its preview (12px `muted-foreground`); then the foot: one pill, what the note links to (`link`, an event or a task) or else its project, none when it has neither, and when it was edited (`formatRelative`: "2h ago") at the end in 12px `muted-foreground`. The pill (`size="sm"`, 22px) opens its `EntityHoverCard` after about 400ms of pointing.
- **One height:** 140px for every card, with or without a pill, so a grid's rows line up.
- **Empty note:** a note with no text yet (no `preview`, or only whitespace) says "Empty note" where the preview goes.
- **Grids:** cards fill equal columns, never narrower than about 240px: three across in wide windows, two in compact ones. Home's Recent notes draws three the same in a `HomeCards` row.
- **Opening it:** `onOpen` opens the note on a click (not on its pill) or on Enter while the card itself is focused; `onOpenEntity` opens what the pill points at, with its summary (pages pass the app's `useOpenEntity()`).
- **As a link** (`render={<a href=… />}`): it keeps the card's look, with no underline.
- **Motion.** The edge on hover in `duration-fast`; nothing else moves. Story **Reduced motion**, on the Motion toolbar's `reduce`.
- **Loading.** `NoteCardSkeleton`, drawn on the card's own classes (its 140px height, padding and surface): the glyph and title, two preview lines, then the pill and the time at the foot (story **Loading**).
