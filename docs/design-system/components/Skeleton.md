# Skeleton

shadcn's Skeleton on `skeleton` (white 6% in dark, as a hovered item; black 8% in light, a step firmer than a hover, so it shows on the white panel and on a `card`), pulsing gently, and still under reduced motion. Shapes: `block` for text bars (6px corners, as Figma's `Skeleton` symbol; the written spec's 8px is superseded), `icon` (a 16px icon's square, `radius-check`), `circle` for pills, and `card` (the card recipe: `board-card`, its inset edge and `shadow-board-card`).

Match the shape of what loads, from the component that draws it: each keeps its own skeleton beside it, on its own grid or classes, so the two can't drift (README, "Loading"). `TaskRowSkeleton` and `ListRowSkeleton` (and on it `NoteRowSkeleton`, `ProjectRowSkeleton`, `TrashRowSkeleton`) for rows, `GroupHeadingSkeleton`, `BoardColumnSkeleton`, `NoteCardSkeleton` with `NoteCard`. A page's or a sheet's loading state is built from those and its own frame: `TaskPageLoading`, `NotePageLoading`, `ProjectLoading`, `SheetBodySkeleton`. A bar for a line of text sits in a box of that line's height, so the text lands where its bar was.

**Base UI:** No Base UI part: plain markup.

**Motion.** A 2s opacity pulse, down to half and back. Under reduced motion, the system's or the app's (`data-motion`), it holds still at 75%, as the Home light stops: an endless loop is motion too (story `ReducedMotion`).
