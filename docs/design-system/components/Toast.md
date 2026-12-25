# Toast

Toasts: the overlay as a 40px capsule, like the selection bar: glass (`overlay`, blurred 24px) with `shadow-overlay`, fully round, 356px, 16px in on the left, 8px between the icon, what happened, the action and a ghost close (`Dismiss`). With a description, or a title that wraps (measured, `data-multiline`), it is two lines or more, so it takes the overlay's 12px corners (`radius-xl`) and 12px top and bottom instead. Bottom right, 20px from the window's edges, so they never meet the selection bar at the bottom centre. They time out (8s with an action or for an error, so there's time to read it and reach the button; 5s otherwise), swipe away right or down, close with ×, and Esc dismisses.

- Title 13px medium `foreground-strong`; description 12px `muted-foreground`, 2px below. Each is three lines at most, cut with an ellipsis and broken anywhere: the description is an item's name, which can be any length.
- Action: one small `default` button with its keys (`action.keys`: "Undo ⌘Z", from the keymap's `app.undo`): Undo for reversible actions (moved to trash, a task completed out of the view), Retry or Try again for a failure, Open for something made or restored elsewhere.
- `tone`: `success` (the filled completed circle, `status-completed`) for something done, as decided in the Quiet review; `warning` (an amber icon in `warning`) when part of it didn't happen; `error` (an alert circle in `danger`) when it failed; no tone (no icon) for a notice where nothing was done. Everything centres on the capsule's line.
- **Stack:** the newest toast in front; the two before it peek 10px above it, each 20px narrower; pointing at the stack spreads it into a column 8px apart.
- **Motion:** a new toast rises in from just below the window's edge as it fades in, in `duration-slow` (250ms) on `ease-surface`, while the ones behind shift back and shrink. Spreading and restacking move on the same curve. A toast that times out or is dismissed fades where it is in `duration-normal` (150ms) and the rest close up; the front one also sinks back below the edge; a swiped one carries on in the swipe's direction. Under reduced motion it only appears and goes (story `ReducedMotion`).

**When to toast** (the review's R2):

- **Toast what you can't see:** a change that went somewhere else (the trash, the clipboard, a file, another app, another page), a failure (always), or a change that can be undone and whose row left the view. **Say nothing** when the page shows it: a row appears or changes, a pill updates, or the page you're taken to is the thing made (a new project, a converted task).
- **The title is what happened,** past tense, one line, sentence case, no name: "Moved to trash", "Copied as Markdown", "Deleted forever". **The description is which one** (the name, or "3 tasks"), or for a failure why and what to do. A failure's title is "Couldn't <verb> <thing>"; "Something went wrong" only when nothing else is known, and then as the description.
- **No** "successfully", exclamation marks or "Oops".
- **A state that lasts is not a toast:** say it on the page, for as long as it lasts (a note that can't be shown as rich text has a notice above it).
- **Every failure says so:** a mutation's `onError` is `useMutationErrorToast('Couldn't …')`; nothing fails silently.

**Base UI:** `Toast.Provider`, `Toast.Viewport`, `Toast.Root`, `Toast.Content`, `Toast.Title`, `Toast.Description`, `Toast.Action` (Base UI's toasts replace shadcn's Sonner). Pass the tone as the toast `type`. Styles key off `data-expanded`, `data-behind`, `data-starting-style` / `data-ending-style`, `data-swipe-direction` and the `--toast-index` / `--toast-offset-y` variables.
