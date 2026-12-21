# Quiet: motion

How things move in the "Quiet" direction. The live specimens are under **Proposals/Quiet/Motion**:
each has a Play button. [motion.mp4](motion.mp4) is a recording of them, in dark.

The app's motion already does much of this: popovers grow from their anchor, sheets slide in,
dialogs rise, and reduced motion turns it off. This page keeps that and fills in what Quiet adds:
the views that slide, the sheet column, the floating selection bar, groups that fold, a task
leaving when it's done, board drags, the calendar's cards and week steps.

## Rules

1. **Motion says where something came from or went.** It never decorates: no idle animation, no
   stagger, no parallax. The one exception is Home's light, which drifts slowly, and is already
   there.
2. **Quick.** 80ms to 250ms, and 300ms only for a card carried across the board. Something you
   asked for should be there before you've finished asking.
3. **Arrivals ease out, moves ease in and out.** A thing that appears starts fast and settles
   (`ease-out`, `ease-surface`). A thing that goes from one place to another, such as a view's
   thumb, a dropped card or a folding group, speeds up and slows down (`ease-move`).
4. **Exits are about a third quicker** than entries. What you dismissed shouldn't linger.
5. **Nothing bounces.** No overshoot or spring wobble anywhere: it reads as playful, not calm.
6. **Small distances.** An overlay grows from 96%; a dialog from 97% and 8px below; a sheet slides
   its last 16px; the selection bar rises 12px. Nothing flies across the screen.
7. **From where it belongs.** An overlay grows from its anchor (Base UI's
   `--transform-origin`), a sheet from the window's edge, a toast and the selection bar from the
   foot, a week from the direction time went.
8. **Interruptible.** Transitions, not keyframes, so a menu closed while opening turns back from
   where it is.
9. **Layout moves with it.** When something takes room (the sheet's column, a group folding), the
   page around it moves in the same transition, so nothing jumps a frame later.
10. **Reduced motion keeps the meaning.** Movement goes, fades stay short or instant, and the end
    state is identical. The app's `prefers-reduced-motion` block already zeroes the durations; the
    two new ones join it.

## Tokens

The three durations and two curves stay. Two durations and one curve are added.

| Token              | Value                                | For                                                          |
| ------------------ | ------------------------------------ | ------------------------------------------------------------ |
| `duration-instant` | 80ms (new)                           | a press                                                      |
| `duration-fast`    | 100ms                                | hover, exits of overlays, crossfades                         |
| `duration-normal`  | 150ms                                | overlays arriving, switches, chevrons                        |
| `duration-medium`  | 200ms (new)                          | things that change size in place: thumbs, folds, drops, bars |
| `duration-slow`    | 250ms                                | sheets, the sidebar, toasts                                  |
| `ease-out`         | `cubic-bezier(0.16, 1, 0.3, 1)`      | overlays, the selection bar, a card lifted                   |
| `ease-surface`     | `cubic-bezier(0.33, 1, 0.68, 1)`     | dialogs, sheets, toasts, the sidebar                         |
| `ease-move`        | `cubic-bezier(0.4, 0, 0.2, 1)` (new) | a thing moving between two places or changing size           |

## What moves, and how

| What                                            | Movement                                                                                                       | In                   | Out     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------- | ------- |
| Hover (rows, controls)                          | fill and edge only                                                                                             | 100ms                | 100ms   |
| Press (buttons, pills, chips)                   | scale to 97%                                                                                                   | 80ms `ease-out`      | 80ms    |
| Focus ring                                      | none: it appears at once                                                                                       | instant              | instant |
| Views (Open, Upcoming…; a project's tabs)       | the current surface slides to the one chosen; the list below changes at once                                   | 200ms `ease-move`    |         |
| Segmented control, switch                       | the thumb slides; the track's colour fades                                                                     | 150ms `ease-out`     |         |
| Checkbox strip on a row                         | fades in on hover, focus, selection                                                                            | 100ms                | 100ms   |
| Menus, pickers, popovers, tooltips, hover cards | grow from the anchor, 96% to full and 4px toward it, as they fade                                              | 150ms `ease-out`     | 100ms   |
| The calendar's event and task cards             | as a popover, from the clicked block; the block's ring fades in                                                | 150ms `ease-out`     | 100ms   |
| "To schedule" while dragging from it            | fades out as the drag starts, back after the drop                                                              | 100ms                | 150ms   |
| Tooltip delay                                   | 400ms to first show, then instant between neighbours                                                           |                      |         |
| Dialogs, the command palette                    | the backdrop fades; the dialog rises 8px from 97%                                                              | 200ms `ease-surface` | 150ms   |
| A docked sheet                                  | the column opens and the page narrows in one move; the sheet slides its last 16px in                           | 250ms `ease-surface` | 200ms   |
| A sheet showing another item                    | the content crossfades in place; the sheet doesn't move                                                        | 100ms                |         |
| The selection bar                               | rises 12px from the foot as the first item is picked; then only its count changes                              | 200ms `ease-out`     | 100ms   |
| Toasts                                          | up from the foot; a second steps the first back; swiped away sideways                                          | 250ms `ease-surface` | 150ms   |
| A group folding, subtasks showing               | the height closes up as the rows fade; the chevron turns; what's below follows                                 | 200ms `ease-move`    | 200ms   |
| Completing a task                               | the glyph fills (from 60%), the title greys; a 600ms beat; then the row closes up if the view hides done tasks | 150ms, 200ms         |         |
| A new row (quick add, created)                  | opens to its height and fades in                                                                               | 150ms `ease-move`    |         |
| Board: picking up a card                        | grows 2%, tilts 1.5°, takes the floating shadow; its place fades to 35%; the target column tints               | 100ms `ease-out`     |         |
| Board: dropping it                              | eases into its place and lies flat; the cards around it move over together                                     | 200ms `ease-move`    |         |
| Board: a column folding                         | its width closes to the 44px strip; the cards fade first                                                       | 200ms `ease-move`    | 200ms   |
| The sidebar collapsing                          | its column closes; the panel widens with it (as today)                                                         | 250ms `ease-surface` | 250ms   |
| The calendar stepping a week (or day, month)    | the days slide 12px the way time went as they fade; the new ones come from the other side                      | 150ms `ease-out`     | 100ms   |
| The calendar changing view                      | crossfade only                                                                                                 | 150ms                |         |
| Settings: an integration's page and back        | the content crossfades, 8px from the side it came from                                                         | 150ms `ease-out`     |         |

## What doesn't move

- **Navigating between pages.** A page is there at once: the router keeps the old page until the
  new one's data is ready, so there's never a half-drawn page to hide behind a fade.
- **Lists reordering** after an edit (a new due date moves a task): the row is simply in its new
  place. Only a drop on the board animates, as you're watching that card.
- **A page changing layout as the window is resized** is a layout, not an event: where a page has
  no motion of its own for it, the two layouts swap at once. (The task page does have one, below,
  since a sheet docking beside it changes its layout on a click.)
- **Loading.** Skeletons hold the layout and pulse gently (as today); nothing animates in when
  the data arrives. Under reduced motion they hold still (`Skeleton.md`).
- **Theme changes:** instant, as the system's own switch is.

## Building it: CSS, and Motion where it earns its place

Most of this is CSS transitions, as the app does now. [Motion](https://motion.dev) (`motion`,
`motion/react`) is added for the few movements CSS does badly: moving a thing between two places
in the layout, and animating something out after React has removed it.

**Motion**

- **The board** (2.7): cards moving over as one is dropped, and the dropped card settling into its
  place, as layout animations (`layout` on the drawn cards). `@dnd-kit/core` keeps the drag itself;
  its drag overlay carries the card in the hand. Only the drawn (virtualized-in) cards animate,
  which is all you can see.
- **The views' thumb and the segmented control** (2.3, 2.7): one element shared between the
  current options (`layoutId`), so no measuring.
- **The calendar stepping** (3.4): the week leaving and the next arriving from the side time went.
  As built, Motion's `animate` on the element around the one FullCalendar, out then in, rather
  than `AnimatePresence` over two: one calendar keeps its scroll and isn't drawn twice.
- **The selection bar** (2.7): it leaves after the selection is cleared and React has dropped it
  (`AnimatePresence`).
- **The task page's rail and pills** (`features/tasks/components/detail/page-motion.tsx`): opening
  a note beside a task narrows the page, which turns its rail into pills under the title. The
  shell sizes the page by where its panel is heading (`pageWidthBeside`), so that happens once, as
  the sheet starts to move, not partway through the slide. Then, in the sheet's time: the rail's
  column closes up (`duration-slow`, `ease-surface`) as the rail fades out (`duration-fast`), so
  the content never jumps to a new centre (`AnimatePresence`); the properties fade in among the
  pills (`duration-normal`); and the pills under the title in both layouts ("Task note",
  "2 mentions") slide to their new place, each one element to Motion (`layoutId`). Closing the
  sheet runs it back in the column's quicker time (`duration-medium`). The properties do not fly
  from the rail to the row: that is several things crossing the page at once (rule 6).
- **Folds outside the virtualized lists** (the task page's subtasks, a sheet's sections): height to
  and from `auto`.

**CSS, as now**

- Hover, press, focus, switches, checkboxes.
- Everything Base UI opens and closes (menus, pickers, popovers, tooltips, hover cards, the
  calendar's cards, dialogs, the palette, sheets, toasts): its `data-starting-style` and
  `data-ending-style` hooks with the timings above. Base UI decides when these mount and unmount,
  and Motion would fight it.
- The sheet column and the sidebar: the shell's registered-property width transition.
- **Rows in the virtualized lists** (tasks, notes, projects, trash): a row that leaves (completed,
  moved to trash, filtered out by an edit) stays in the list for its exit. It takes a `leaving`
  state, its height closes up in CSS, and it's removed from the data when that ends, so the
  virtualizer measures it shrinking instead of losing its space at once. A new row opens the same
  way. `AnimatePresence` isn't used here: the virtualizer would drop the row's space before the
  exit ran.

**Shared rules for Motion**

- One `MotionConfig reducedMotion="user"` at the root, so reduced motion applies to Motion as it
  does to CSS.
- `LazyMotion` with `domMax` loaded once (layout animations need it), and the `m` components, to
  keep what each page loads small.
- Motion's durations and curves come from the same tokens as CSS: `npm run tokens` also writes them
  into `tokens.ts` (as seconds and Bézier arrays), so the two can't drift apart.
