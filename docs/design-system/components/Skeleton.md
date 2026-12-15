# Skeleton

shadcn's Skeleton on `item-hover` (neutral-800 in dark, as shadcn), pulsing (still under reduced motion), so it shows on the page and on a `card`. Shapes: `block` for text bars (6px corners, as Figma's `Skeleton` symbol; the written spec's 8px is superseded), `icon` (a 16px icon's square, `radius-check`), `circle` for pills, and `card` (the card recipe: `board-card`, its inset edge and `shadow-board-card`).

Match the shape of what loads, from the component that draws it: each keeps its own skeleton beside it, on its own grid or classes, so the two can't drift (README, "Loading"). `TaskRowSkeleton` and `ListRowSkeleton` (and on it `NoteRowSkeleton`, `ProjectRowSkeleton`, `TrashRowSkeleton`) for rows, `GroupHeadingSkeleton`, `BoardColumnSkeleton`, `NoteCardSkeleton` with `NoteCard`. A page's or a sheet's loading state is built from those and its own frame: `TaskPagePending`, `NotePagePending`, `ProjectPending`, `SheetBodySkeleton`. A bar for a line of text sits in a box of that line's height, so the text lands where its bar was.

**Base UI:** No Base UI part: plain markup.
