# ToggleGroup

An immediate choice from a short set, one item always chosen. Its items are capsules; the chosen one carries a thumb that slides to the next one chosen. Two looks (`variant`):

- **`default`, the segmented control:** a capsule track (`segment-track`: white at 4% in dark, black at 4% in light) 2px in, of 24px capsules with 12px medium labels (`segment-foreground` until pointed at or chosen, then `foreground-strong`). The chosen one is the thumb, `segment-thumb` (white at 8% in dark, a white chip in light) with the control's edge and drop (`shadow-segment`). For a quick choice from a short set seen at once: List / Board, 12 / 24 hour, a calendar range, the kind in Home's `CaptureBox`, choices inside settings rows.
- **`views`:** plain words, the chosen one on the control surface: 28px capsules with 13px medium labels, 2px apart; pointing at another gives it the `hover` fill. The views that lead a page (Open, Upcoming, Completed, All; a project's Overview, Tasks, Notes) and ⌘K's scopes, each with its count in the secondary grey, as part of the label ("Tasks 12").

- `size="sm"`: a 24px track, items 10px to a side.
- `items`: `{ value, label?, icon?, iconColor?, count? }`; or `ToggleGroupItem` children. An icon (14px) leads the label; an icon-only item is a circle and needs a `value` that reads as a name.
- Focus: an item takes `shadow-focus`. Disabled items are at 45%.
- Short of room (a page's toolbar at 200% zoom), `views` scroll sideways with no scrollbar rather than run under what follows them, and the chosen one is scrolled into view (story `ViewsNarrow`).
- Page sections (a project's Overview, Tasks and Notes) are a `ToggleGroup` too, `variant="views"`. The calendar's Day / Week / Month is a button with a menu, as its keys D, W and M are how it's mostly changed.

**Base UI:** `ToggleGroup` with `Toggle` items (`@base-ui/react/toggle-group`, `toggle`). Styles key off `data-pressed` on the chosen item.

**Motion:** the thumb is one element per group shared between the items (Motion's `layoutId`), so it slides from the old choice to the new, under the labels of the items it passes: 150ms `ease-out` in the segmented control, 200ms `ease-move` for views; the labels' colour fades in 100ms. Under reduced motion it moves at once (story `ReducedMotion`). A group drawn again somewhere else as its value changes (the project page's tabs, in each tab's own header) names its thumb (`thumbId`), so the thumb slides from the group that left.
