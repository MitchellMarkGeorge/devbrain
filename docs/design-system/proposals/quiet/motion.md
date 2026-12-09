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
| Dialogs, the command palette                    | the scrim fades; the dialog rises 8px from 97%                                                                 | 200ms `ease-surface` | 150ms   |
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
- **The property rail turning into pills** on a narrow page: it's a layout, not an event.
- **Loading.** Skeletons hold the layout and pulse gently (as today); nothing animates in when
  the data arrives.
- **Theme changes:** instant, as the system's own switch is.
