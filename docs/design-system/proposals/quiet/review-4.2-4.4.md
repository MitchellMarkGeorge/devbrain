# Quiet: review, 4.2–4.4 (contrast, accessibility, consistency)

Phase 4 of the [implementation plan](implementation-plan.md), steps 4.2 (contrast), 4.3
(accessibility) and 4.4 (consistency audit), over `redesign/quiet` at `9668253` (phases 0–3
merged). A findings report: **nothing is fixed here.** The fixes follow the user's triage, as
stacked pull requests by kind (contrast, keyboard, ARIA, consistency). 4.1 (each page against its
proposal) is a separate review.

This pull request also adds what the review needed to run, and keeps it for the fixes and for 4.5:

- `scripts/check_contrast.mts` checks the new surfaces (below). Its new failures are listed in
  `KNOWN_FAILURES` against the findings here, so `npm run contrast` still passes and fails only on
  a new pair.
- `@storybook/addon-a11y`, which the plan asked for in phase 2. Storybook's a11y panel runs axe on
  each story, set to `test: 'todo'` (it lists violations, never fails) until 4.3's fixes land.

**Severity:** **must fix** fails WCAG AA, breaks a keyboard path, or is a bug. **Should fix** is an
inconsistency with the system. **Nit** is polish. "(decide)" marks a should fix that runs into a
choice the docs made on purpose. Each finding gives where it is, why it matters, its severity and
a proposed fix. I checked the "Decided" notes in [pages.md](pages.md) and left out what the user
chose (Home's rows don't select; project cards don't select; the calendar's proportional digits).

**Ids:** C (contrast), X (axe), K (keyboard and the accessibility tree, in the app), A and B (4.4).
Where two passes found the same thing it is counted once, and the other says where.

## Summary

| Step                     | Must fix | Should fix | Nit    |
| ------------------------ | -------- | ---------- | ------ |
| 4.2 Contrast             | 7        | 2          | 2      |
| 4.3 axe (Storybook)      | 3        | 3          | 3      |
| 4.3 Keyboard, tree, zoom | 6        | 11         | 13     |
| 4.4 Consistency          | 4        | 31         | 17     |
| **Total**                | **20**   | **47**     | **35** |

**Top issues:**

1. **Focus you can't see or follow.** 17 components draw focus as a 50% grey halo (about 1.9:1;
   4.4 A.6). Tab out of a docked sheet loops back into it (KM1). Tab out of the calendar's card
   strands it open, and then Esc doesn't close it (KM2).
2. **Rows a screen reader can't read.** Every list row is `role="row"` with no `gridcell`, and
   Home's rows sit in no grid (X1). Board cards aren't announced as selected, and ⌘A doesn't work on
   the board (KM8). A linked-task row is a button inside a button (X4).
3. **Contrast in the new surfaces.** A switch that's off is 1.4:1 (C1). Labels drawn in the
   placeholder grey are 4.17:1 (C5). The time on a dark event is as low as 2.78:1 on Google's
   colours (C3). Dimming by opacity drops Home's tomorrow and cancelled events to 2.35:1 (C7).
4. **200% zoom at 960 wide:** the views run under Filter/Display on Tasks, Focus, Projects and
   the board (KM3).
5. **Bugs:** the task and note pages show a ⌘⌫ that isn't bound (B.5). The calendar card offers
   Mark done on Linear tasks and always fails (B.1). The event sheet's pills are named "Date",
   "Repeat" and "Calendar" without their values (KM4).
6. **Consistency:** dates have two pickers, and from a list you can't pick an arbitrary date
   (B.1). Dialogs have no primary or two (B.3). `row-selected` and `ring` live on beside their
   replacements, with about 20 dead tokens (A.6). 15 buttons still use title case (B.6).

**Decisions needed before fixing:** C4 (placeholder text at 3:1 on purpose, or 4.5:1), C10 (field
edges at 1.2:1, or 3:1 where the edge is how you find a field), KS11 (add a Motion setting to the
app, or drop the comments that promise one), and whether the 22px pills (F1) take a 24px hit area
(X6).

## 4.2 Contrast

**How:** `npm run contrast`, extended in this PR (`scripts/check_contrast.mts`): it now resolves any
`color-mix(in srgb, A N%, B)` (and a `var()` percentage, as the event tints use), stacks a
translucent surface on the one under it (`a@b`), and checks, in both themes:

- every text tier on canvas, panel, overlay, dialog, card, muted, secondary, a hovered row
  (`hover`), a selected row (`accent-tint`) and `row-selected`;
- the accent, red, amber and green as text on their surfaces (a link, a live figure, a destructive
  item, today and overdue, "on track"), and the white number on the date picker's red today chip;
- focus rings, checkbox and switch boundaries at rest, hover and focus;
- the control surface (button, pill, field, the segmented thumb, a pill stepped up on a filled
  row), lifted things (a board card at rest and lifted, an overlay's card, the sidebar's current
  item), the calendar's event tints for every swatch at rest and hovered, and notices (amber, red,
  neutral);
- boundaries (`control-edge`, `input`, `check-edge`) are measured and printed apart, never failed:
  WCAG 1.4.11 asks 3:1 only where the edge is how the control is found.

540 pairs. Everything listed below is in `KNOWN_FAILURES` with its finding id, so the script still
passes and fails on anything new; each entry comes off as its fix lands. Then axe (4.3) measured
the rendered stories, which found pairs the token script can't see (opacity, a token used for the
wrong job); those are C5–C9.

| #   | Where                                                                                                                                                                                                                                                                                                    | Pair and ratio (needs)                                                                                                                                                                                                                                              | Why it matters                                                                                                                                                                                                                             | Severity            | Proposed fix                                                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | `ui/Switch` off (`Switch.module.css:18`; `switch-off`), every theme and surface; no hover state                                                                                                                                                                                                          | dark track on panel **1.42**, card/dialog **1.52**; light track on panel/dialog **1.38**, card 1.38; light thumb (white) on the track **1.38** (3:1)                                                                                                                | Off is the only state not drawn in the accent: the track is all that says a switch is there and which way it's set (1.4.11). In light the white thumb on a pale track vanishes. The plan asks 3:1 at hover and focus too; it has no hover. | **must fix**        | Give the off track a 1px inset edge in `check-edge-hover` (`neutral-500`: 4.18:1 on the dark panel, 4.74:1 on white), so off reads at rest, not only on hover; or darken `switch-off` itself to an opaque step that reaches 3:1 (and give light's white thumb its `shadow-control` edge). A hover step (the edge a shade stronger) matches Checkbox. Update `Switch.md` and its stories. |
| C2  | Light, a selected row (`accent-tint`) with a today date or amber warning (`TaskRow` `.date.today`, `BoardCard` selected)                                                                                                                                                                                 | `date-today`/`warning` (`amber-700`) on `accent-tint` **3.98**; on a selected board card **4.38** (4.5)                                                                                                                                                             | "Due today" is the date a user scans a selection for. Amber over blue also loses hue contrast.                                                                                                                                             | **must fix**        | Light `date-today` and `warning` → `amber-800` (5.61:1 on the tint, 6.50:1 on the canvas; add `--amber-800`), or keep the amber and lighten light `accent-tint` to 12% (needs re-measuring the selected text). New value goes in `tokens.json`.                                                                                                                                          |
| C3  | Dark event blocks: the time line (`EventBlock.module.css:63`, `muted-foreground`) on a hovered/selected tint                                                                                                                                                                                             | amber hover **3.68**, green hover **3.99** (4.5); at rest amber 4.54 and green 4.82 (barely). Google Calendar's own colours (`EVENT_COLORS`, `google-calendar/schema.ts:57`) are worse: 11 of their 22 pairs fail, down to **2.78** (Graphite hover), 2.91 (Banana) | Every time on a coloured event in dark. Synced calendars bring pastel colours the swatches don't have, so this is common, not an edge case.                                                                                                | **must fix**        | On an event block draw the time in `foreground` (`neutral-300`: 4.84:1 on the worst Google tint, Graphite hovered) rather than `muted-foreground`, keeping the title in `foreground-strong`; light passes and can stay. Update `EventBlock.md`.                                                                                                                                          |
| C4  | `placeholder-foreground` (`neutral-500`) as an empty field's hint: `ui/Input`, `Textarea`, `Select`, the editor's "Untitled", the title bar's "Search or jump to…"                                                                                                                                       | dark on panel **4.18**, card/dialog/muted **3.78**, field fill 3.97; light on muted **4.35**; the title bar's search field **4.22** (4.5)                                                                                                                           | WCAG 1.4.3 counts placeholder text as text. The README (`placeholder-foreground` row) chose 3:1 on purpose ("a step quieter, so an empty field never reads as filled"), so this needs your call.                                           | should fix (decide) | Either keep 3:1 and record it in the README as a deliberate exception, or move the placeholder to 4.5:1. Dark's muted tier is already `neutral-400` (7:1), so a 4.5:1 placeholder would sit between the two at about `neutral-450`, a new step and a smaller gap. Recommended: keep it and record it. Labels drawn in this grey are a different matter (C5).                             |
| C5  | `placeholder-foreground` used as **labels**, not placeholders: `DetailSection` quiet titles (`DetailSection.module.css:26`: "Subtasks", "Properties"), `PropertyRow` labels and group labels (`PropertyRow.module.css:66,74`: "Status", "Due"), `ProjectPage.module.css:130`, `EventSheet.module.css:57` | dark **4.17** on the panel (4.5). axe: 51 nodes on `Screens/TaskDetail`, `Screens/Projects`, `Screens/Calendar/Sheets`                                                                                                                                              | These are real text the user reads to know what a value is. The CSS comment ("short labels… 3:1 is enough") applies the placeholder's exception to labels, which WCAG doesn't allow.                                                       | **must fix**        | Use `muted-foreground` for labels and section names (the secondary grey); keep the placeholder grey for placeholders only. Update `PropertyRow.md`, `DetailSection.md`.                                                                                                                                                                                                                  |
| C6  | Sidebar group labels, "Favorites", "Recents" (`Sidebar.module.css:177`: `muted-foreground` at 75%)                                                                                                                                                                                                       | light **3.88** on the canvas (4.5); dark passes                                                                                                                                                                                                                     | Group names are text, and they're buttons (they fold).                                                                                                                                                                                     | **must fix**        | Plain `muted-foreground` (light 7.17:1 on the canvas); the label already sits a size down. Update `Sidebar.md`.                                                                                                                                                                                                                                                                          |
| C7  | Dimming by opacity: Home's tomorrow meeting (`HomeRow.module.css:25`, `data-muted`, 0.5); a cancelled event pill (`EntityPill.module.css:17`, 0.6)                                                                                                                                                       | HomeRow time **2.35**, title 3.40 (light); EntityPill **2.92** light, **3.31** dark (4.5)                                                                                                                                                                           | Opacity drops every tier below AA at once. These are still content (a meeting tomorrow, an event that was cancelled), not disabled controls, so the exemption doesn't apply.                                                               | **must fix**        | Dim by tier, not opacity: title in `muted-foreground`, meta in `muted-foreground` (a cancelled pill can add a strike-through, which says more than fading). Update `HomeRow.md`, `EntityPill.md`.                                                                                                                                                                                        |
| C8  | Editor callouts' label ("Note", "Warning"; `Callout.tsx:66`, `--callout-colour: var(--swatch-*)`)                                                                                                                                                                                                        | light: amber `swatch-amber` on white **2.13**, blue **3.76**; dark passes (4.5)                                                                                                                                                                                     | The label names the callout's kind.                                                                                                                                                                                                        | **must fix**        | Keep the swatch on the bar and icon (3:1 glyph) and draw the label in `foreground-strong`; or map callouts to the text-safe tokens (`warning`, `accent`, `danger`).                                                                                                                                                                                                                      |
| C9  | Board drag: the card's own place (`BoardCard.module.css:161`, `data-placeholder`, 0.35)                                                                                                                                                                                                                  | text **1.68–2.75** (4.5)                                                                                                                                                                                                                                            | Only while dragging, and it's a copy of the card in the hand (which reads). Decorative by intent.                                                                                                                                          | nit                 | Mark the placeholder `aria-hidden` (it's a duplicate) so axe and screen readers skip it; no colour change needed.                                                                                                                                                                                                                                                                        |
| C10 | Field and control edges (`control-edge`, `input`)                                                                                                                                                                                                                                                        | dark 1.12–1.31, light 1.22–1.26 (3:1 where it's how a field is found)                                                                                                                                                                                               | Buttons and pills are found by their label, so this is fine for them. A text field with no value and a quiet placeholder (C4) is found by its edge alone, which is 1.2:1. It's the Quiet look by design.                                   | should fix (decide) | Leave buttons and pills. For an empty `Input`/`Textarea` outside a dialog's form layout, either a `Field` label above it (most already have one; audit the rest: the title bar search, Integrations search) or the edge at `check-edge` when empty. Decide before fixing.                                                                                                                |
| C11 | Checkbox at rest (`check-edge`)                                                                                                                                                                                                                                                                          | dark 2.25–2.53, light 2.05–2.58                                                                                                                                                                                                                                     | Subdued at rest on purpose (`Checkbox.md`), and shown only on hover, focus and selection in lists; hover is 3.4–5.4:1.                                                                                                                     | nit (decided)       | None. Recorded so 4.5 doesn't re-raise it. Outside lists (settings, dialogs) the checkbox is shown at rest and its label carries it.                                                                                                                                                                                                                                                     |

**Passes** (with the closest margins, so a later token change knows where the edge is): every text
tier on canvas, panel, overlay and dialog; the accent as text (dark 4.77 on a dialog/card, light
4.80 on a hovered row); light amber text on the canvas and a hovered row (4.50–4.61: one step from
failing); "on track" green (light 4.56 on a hovered row); the white number on the red today chip
(4.77); every focus ring and `check-edge-hover`; text on the control surface, on lifted cards, on
the sidebar's current item; DevBrain's swatches as event tints in light; notices.

## 4.3 Accessibility

### axe over Storybook

**How:** added `@storybook/addon-a11y` (this PR: `.storybook/main.ts`, and `a11y: { test: 'todo' }`
in `preview.tsx`, so the panel lists violations without failing a story until the fixes land; switch
it to `'error'` after). For the whole catalogue I also ran axe-core 4 through Playwright against the
built Storybook: all 863 stories outside `Proposals/*`, in dark and light (1,726 runs, 0 errors),
WCAG 2.0/2.1/2.2 A and AA plus best practice, with reduced motion so nothing is caught mid-transition
(`region`, `landmark-one-main`, `page-has-heading-one` off: a story isn't a page). Contrast findings
are C2–C9 above.

| #   | Rule (impact)                                                                                            | Where                                                                                                                                                                                                                                                                                                                                                                                                                   | Why it matters                                                                                                                                                                                      | Severity     | Proposed fix                                                                                                                                                                                                                                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | `aria-required-children`, `aria-required-parent` (critical)                                              | Every list row: `ListRow.tsx:110`, `TaskRow.tsx:447`, `HomeRow.tsx:69,168`, `VirtualCardGrid.tsx:110`, and the lists that wrap them (`TaskList.tsx:507`, `NoteList.tsx:333`, `ProjectList.tsx:338`). 34 story titles, 16 screens (with X2's listboxes, 1,856 nodes). `role="row"` holds icons and buttons directly, with no `gridcell`; `HomeRow` and a row outside a list have no `grid` parent                        | A screen reader in a grid reads a row by its cells; with none, it announces "row" and then nothing, or flattens the pills into one string. It's the row that every page uses.                       | **must fix** | In `ListRow` (and `TaskRow`, `HomeRow`) wrap the content in one `role="gridcell"` (the row stays one cell, which is how a list-like grid reads best), and make sure every container is `role="grid"` (Home's meeting rows: `HomeTaskList` has it, the meetings section doesn't). One change in `ListRow` covers most. Add a test asserting the roles. |
| X2  | `aria-required-children` (critical)                                                                      | The editor's slash and mention menus (`Editor/SlashMenu`, `Editor/MentionMenu`): a `listbox` holding `separator`s; "No results" leaves an empty listbox                                                                                                                                                                                                                                                                 | A listbox may hold only options and groups; screen readers miscount options.                                                                                                                        | should fix   | Group options under `role="group"` with `aria-label` (the separators become presentation), and render no listbox when there are no results (the empty state as a status).                                                                                                                                                                             |
| X3  | `label-content-name-mismatch` (serious, 2.5.3)                                                           | The title bar's search field (`WorkspaceShell.tsx:300`, `aria-label="Search"` over the page title it shows: 236 nodes); the date pickers' day buttons (`ui/Calendar`: 1,450 nodes; visible "22", name "Monday, June 22nd, 2026"); `WorkspaceButton.tsx:36` (the avatar letter); `BoardColumn`'s folded strip ("Unfold Completed" over "Completed 12"); `FormatToolbar`'s "Turn into"; `EntityPill`'s cancelled meetings | Voice control users say what they see ("click Tasks"); a name that doesn't contain it doesn't match. The day buttons are a false positive in practice ("22" is in "22nd"), but the others are real. | should fix   | Name the search field from what it shows: `aria-label={`${title}, search`}` (or `aria-labelledby` the title plus "Search"); folded column "Completed, 12, unfold"; Turn into: include the block type shown ("Paragraph, turn into"). Leave the day buttons.                                                                                           |
| X4  | `nested-interactive` (serious)                                                                           | `lists/LinkedTaskRow` (`LinkedTaskRow.tsx`, a `role="button"` row holding its status button), in the task page's and sheets' linked tasks                                                                                                                                                                                                                                                                               | A button inside a button: screen readers read the outer one only, and the status inside can't be reached by name.                                                                                   | **must fix** | Make the row a `ListRow`-style row (`role="row"` + a gridcell, Enter opens) inside a `grid`, or make only the title the link/button and leave the status beside it.                                                                                                                                                                                   |
| X5  | `aria-allowed-attr` (critical)                                                                           | `board/BoardCard` (`BoardCard.tsx:199`): `aria-selected` on a `listitem` (or no role in its own story)                                                                                                                                                                                                                                                                                                                  | `aria-selected` is ignored on a listitem, so a selected card is never announced as selected.                                                                                                        | **must fix** | Make the column a `grid` (or `listbox` with `aria-multiselectable`) and cards `row`+`gridcell` (or `option`), as the list does after X1.                                                                                                                                                                                                              |
| X6  | `target-size` (serious, 2.5.8 AA)                                                                        | `LinkedTaskRow`'s status (20×20), small pills (`EntityPill` `sm` 22px tall, the split pill's chevron 23px wide) packed with < 24px between them on board cards and hover cards; a 16px-tall calendar event                                                                                                                                                                                                              | 2.5.8 needs 24×24 or 24px of clear space. Pills at 22px are a design decision (F1: "pills are the surface at 22px"); most pass by spacing, these don't.                                             | should fix   | Status in `LinkedTaskRow` → 24px hit area (keep the 16px glyph); give `sm` pills a 1px larger hit area via padding or a `::before` hit target; leave the 16px events (the grid's own scale; a 15-minute event).                                                                                                                                       |
| X7  | `aria-dialog-name` (serious)                                                                             | The calendar's event/task card popover (`Screens/Calendar/Sheets`, a Base UI `Popover` with `role="dialog"`)                                                                                                                                                                                                                                                                                                            | A screen reader announces "dialog" with no name when it opens.                                                                                                                                      | **must fix** | `aria-labelledby` the card's title (or `aria-label` = the event's title).                                                                                                                                                                                                                                                                             |
| X8  | `aria-hidden-focus` (serious)                                                                            | `Screens/Menus/Detail menus`: Base UI's focus guards inside an `aria-hidden` region (two menus open at once in the gallery)                                                                                                                                                                                                                                                                                             | Only in the gallery story (two modal menus open together), which the app never shows.                                                                                                               | nit          | None in the app; open one menu per story, or mark the gallery `a11y: { disable }`.                                                                                                                                                                                                                                                                    |
| X9  | `button-name`, `aria-progressbar-name` (critical/serious)                                                | `ui/Select` with a placeholder and no label (`UI/Select / Groups And Placeholder`); `ui/Progress`'s Default story                                                                                                                                                                                                                                                                                                       | Stories only (the app passes a label to both); still, a combobox showing a placeholder has no name.                                                                                                 | nit          | Give the stories labels; make `Select` require `aria-label` when it has no `Field` (a type error, as `IconButton` does).                                                                                                                                                                                                                              |
| X10 | `heading-order`, `empty-heading`, `aria-prohibited-attr`, `scrollable-region-focusable` (moderate/minor) | `Screens/Projects/Projects` (h3 under h1, `ProjectOverview`), the due date picker's `h3`; the editor's empty "Untitled" `h1` and heading placeholders; `<kbd aria-label="Enter to apply">` (`LinkToolbar`); the slash menu's scroll viewport                                                                                                                                                                            | Small; the empty headings are the editor's placeholders (expected while empty).                                                                                                                     | nit          | Overview's sections as `h2`; drop the `aria-label` on `kbd` (wrap it in a span with the text, or `aria-hidden` the kbd beside visible text). Leave the editor's placeholders.                                                                                                                                                                         |

### Keyboard, the accessibility tree, reduced motion, zoom and motion (the app)

**How:** the built app (`npm run build`, Electron 45.6 under `xvfb-run`), driven with Playwright over
the showcase workspace (`scripts/setup_showcase_workspace.mts`, the clock pinned to Mon 14 Dec,
10:40), and an empty folder for onboarding. Every page in the plan's list was walked by keyboard.
Accessibility tree: `ariaSnapshot()` on a row, a pill, the selection bar, a dialog, the
integrations index, the sidebar's items and a sheet. Reduced motion: `prefers-reduced-motion`
emulated. 200% zoom: a 960px-wide window at zoom factor 2. **[ran]** means seen in the app;
**[code]** means read from the source. There was no real screen reader: what a screen reader
would announce is inferred from Chromium's accessibility tree, so a VoiceOver pass is still owed
(4.5). Timings come from software rendering under Xvfb (±1 frame).

#### Must fix

##### KM1. Tab out of a docked sheet loops back to its middle (task, event and note sheets) [ran]

- **Where:** in any docked sheet (Tasks board → Enter on a card; Calendar → event → Enter → Enter;
  a note opened from a task sheet), Tab from the last control ("Add subtask", "Add task", the last
  to-do) goes back to the Description/Note editor, never to the sheet's header or out to the page.
  Tab then cycles Description → … → last control. Seen in all three sheets.
- **Why:** this is a broken forward Tab path. Shift+Tab and Esc still work, so it is not a WCAG
  2.1.2 trap in the strict sense. But a keyboard user can't reach the header (×, "Open as page",
  "…") or the page by tabbing forward.
- **Cause (hypothesis):** `src/renderer/components/ui/Sheet/Sheet.tsx:56-61,96`. The docked sheet is a
  non-modal Base UI `Drawer` opened from the URL, with no `Trigger`. When focus leaves through the
  end guard, the non-modal focus manager has no reference element to go back to.
- **Fix:** give the docked popup an explicit focus order on leaving. Either send the end guard
  to the page's next tabbable (the element that opened the sheet, or `main`), or make Tab wrap
  to the sheet header. Then add a routing test for "Tab past the last control".

##### KM2. The calendar's event/task card lets focus escape, then won't close on Esc [ran]

- **Where:** Calendar → focus an event → Enter (card opens, focus on the card) → Tab ×5. Focus goes
  through Delete, Close, Open, then an empty focus-guard `span` (it gets the ring), then to
  "Hide sidebar" at the top of the window. The card stays open over the grid, and Esc (with focus
  outside it) no longer closes it. Capture: [calendar-card-focus-escaped](review-4.3-calendar-card-focus-escaped.png).
- **Why:** focus jumps to the top of the window and loses the user's place in the calendar
  (2.4.3 Focus Order). An open popover is left stranded.
- **Cause:** `src/renderer/features/calendar/components/cards/CalendarItemCard.tsx:94-105`:
  `Popover modal={false}` anchored to a virtual `anchor`, with no trigger. It has the same root as M1.
- **Fix:** on Tab out, close the card and focus the event block it came from (`finalFocus` set to
  the block's element). Or keep focus inside the card (`modal="trap-focus"`) until Esc or Enter.

##### KM3. 200% zoom at 960 wide: the page toolbar's views slide under Filter/Display [ran]

- **Where:** Tasks (list and board), Focus, Projects at 480 CSS px (960 at 200%). The views group
  runs under the right-hand buttons. On Projects, "Completed"/"All" and "Filter"/"Display" print
  over each other ("ComplFiltedr AllDisplay"). On Tasks, "All" covers Filter's icon. On Focus,
  "This week" is under Filter. Captures: [zoom200-projects](review-4.3-zoom200-projects.png), [zoom200-tasks](review-4.3-zoom200-tasks.png),
  [zoom200-focus](review-4.3-zoom200-focus.png), [zoom200-board](review-4.3-zoom200-board.png).
- **Why:** this fails 1.4.10 Reflow and 1.4.4 Resize Text: text overlaps and becomes unreadable,
  and part of a control is covered.
- **Cause:** `src/renderer/components/shell/Page/Page.module.css:55-66`. `.start` has `min-width: 0`
  and `flex: 1 1 auto`, but its child ToggleGroup (`.views`, `ToggleGroup.module.css`) neither
  shrinks, wraps nor scrolls, so it overflows into `.end`.
- **Fix:** let the views group scroll horizontally (`overflow-x: auto`, with the thumb kept in
  view). Or wrap the toolbar onto two lines below a container width. Or fold the views into a
  menu at narrow widths, as the calendar header already shortens itself.

##### KM4. Event sheet pickers: the accessible name drops the value (Label in Name) [ran]

- **Where:** Event sheet. The Date pill shows "Mon, Dec 14" but is named "Date". The repeat pill
  shows "Does not repeat" and is named "Repeat". The calendar pill shows "DevBrain" and is named
  "Calendar". The time pills do it right ("Start time: 11:00 AM"). Capture:
  [event-sheet-pill-labels](review-4.3-event-sheet-pill-labels.png).
- **Why:** this fails 2.5.3 Label in Name: a voice-control user saying "click Mon, Dec 14" can't
  reach it, and a screen reader hears "Date, button" with no date.
- **Cause:** `src/renderer/features/calendar/components/pickers.tsx:59` (`aria-label="Date"`),
  `:214` (`aria-label="Repeat"`), `:259` (`aria-label="Calendar"`).
- **Fix:** `aria-label={`Date: ${text}`}`, and the same for the others. Or drop the aria-label
  and let the `<dt>` label the pill.

##### KM5. (Same as X4, counted there.) Note's Tasks popover: a row with role="button" contains a button [ran]

- **Where:** Note page → "Tasks, 1 of 4 done" popover. Each row is `div[role=button][tabindex=0]`
  with a "Status: …" button inside it. Capture: [note-tasks-popover-nested-buttons](review-4.3-note-tasks-popover-nested-buttons.png).
- **Why:** nested interactive controls (axe `nested-interactive`, 4.1.2). Screen readers flatten
  the row's children, so the inner status button can't be found or announced.
- **Cause:** `src/renderer/components/lists/LinkedTaskRow/LinkedTaskRow.tsx:52`. `MentionRow.tsx:55`
  uses the same pattern, but has no inner button.
- **Fix:** make the row a plain container. Put the open action on the title (a real `<button>` or
  link, stretched over the row with `::after`), with the status button beside it.

##### KM6. (Same as X1, counted there.) Rows without cells; Home rows with no grid [ran]

- **Where:** every task grid (Tasks, Focus, the task page's subtasks, a project's Up next):
  `role="row"` holds buttons and text directly, with no `gridcell`. (Group headings do have a
  gridcell.) Home's meeting rows are `role="row"` with no grid, table or rowgroup around them.
- **Why:** ARIA's required parent/children rules (axe `aria-required-children`,
  `aria-required-parent`, 1.3.1). Screen readers may drop out of table mode or announce nothing
  useful. Axe over Storybook should flag these too.
- **Cause:** `src/renderer/components/lists/TaskRow/TaskRow.tsx:447` (no gridcell wrapper);
  `src/renderer/components/home/HomeRow/HomeRow.tsx:69,168` (role="row"; its section isn't a grid).
- **Fix:** wrap the row's content in one `role="gridcell"`, as the heading rows do. For Home, drop
  `role="row"`: the rows are open-only and deliberately don't select, so a list of buttons or links
  fits, or a `role="grid"` on the section.

##### KM7. Editable page titles are headings named "Title" / "Name" [ran]

- **Where:** the task page (`h1` named "Title"), the note page ("Title"), the project page
  ("Name"). Each is `<h1 contenteditable aria-label="Title">`. Heading navigation lists "Title"
  on every task and note page, and AT isn't told the heading can be edited. Sheets already do this
  right: a `heading` that contains `textbox "Title"`.
- **Why:** 2.4.6 Headings and Labels (the heading doesn't describe the page) and 4.1.2 (an
  editable region with no textbox role).
- **Cause:** `src/renderer/features/tasks/page/TaskPage.tsx:173`,
  `src/renderer/features/notes/page/NotePage.tsx:165`,
  `src/renderer/features/projects/components/detail/ProjectOverview.tsx:132` (all on `EditorTitle`).
- **Fix:** follow the sheets' structure: `<h1><span role="textbox" contenteditable
aria-label="Title">…</span></h1>`, or render `EditorTitle` inside the heading. The heading's name
  then becomes the task's title.

##### KM8. (Also X5 and 4.4's B.2; counted here.) Board: Ctrl+A doesn't select all; cards are announced as bare list items [ran]

- **Where:** Tasks → Board. `x` selects a card and Esc clears, but Ctrl+A does nothing (the bar
  still says "1 selected"). The plan wants ⌘A on every list that selects. Each card is
  `div[role=listitem][tabindex=0]` with no name and no selected state, so a screen reader hears
  "list item" and the card's text, and nothing says it is selected or can be acted on.
- **Why:** a broken keyboard path the plan requires (Phase 3: "Selection on every list … ⌘A
  selects all"). For the cards, 4.1.2 (no role or state).
- **Cause:** `src/renderer/keyboard/default-keymap.ts` `boardEntries` (~l.183-305) has no `mod+a`, and
  `board-commands.ts` has no selectAll. `src/renderer/components/board/BoardColumn/BoardColumn.tsx:259`
  and `features/tasks/components/views/board/board-drag.tsx:98` set `role: 'listitem'`.
- **Fix:** add `{ scope: 'board', keys: 'mod+a', command: 'board.selectAll' }` and its command.
  Give a card `aria-label` = its title and expose selection: `aria-selected` on a
  grid/listbox-style structure, or `aria-pressed`/`aria-checked` on the card.

#### Should fix

##### KS1. Focus is lost after some actions [ran]

- After confirming "Move to Trash" for selected rows, focus goes to `<body>`. Fix: focus the next
  row, or the list.
- In a sheet, opening a linked item (task sheet → "Proration rules" pill → note sheet) leaves
  focus on `<body>`: the pill that had focus is unmounted. Fix: when `sheet.show` swaps content,
  focus the sheet's popup or its title (`src/renderer/sheets/*Sheet.tsx`, `EntitySheet`).
- Opening a page (Enter on a row → task page) leaves focus on body. `leaveFocus` does this on
  purpose for `g` navigation, but a screen reader announces nothing. Consider focusing `main`
  or the h1 (with `tabIndex=-1`) on route change.

##### KS2. Esc with focus on the selection bar doesn't clear the selection; its arrows don't move [ran]

- Focus "Status" on the bar → Esc: the selection stays (Esc is scoped to the list). The bar has
  `role="toolbar"`, but ←/→ don't move between its buttons; every button is its own Tab stop.
- **Cause:** `src/renderer/components/lists/SelectionBar/SelectionBar.tsx:118-125` (role=toolbar),
  `src/renderer/keyboard/list-commands.ts` (`list.clearSelection` only `inList`).
- **Fix:** handle Esc on the bar (clear, then return focus to the list). Either add roving arrow
  keys, or use `role="group"`.

##### KS3. Pills and icons named twice, or with the key glyph in the name [ran]

- Status and priority pills: "Not started Not started", "Low priority Low", "High priority
  High", "In progress In progress" (create dialog, task page rail, sheets, Home composer). The icon
  is `role=img` with a label, next to the same visible text. Fix: `aria-hidden` the icon when
  text is next to it (`StatusIcon`/`PriorityIcon` with a `decorative` prop;
  `src/renderer/components/entities/PriorityIcon/PriorityIcon.tsx:61`).
- Key hints counted in names: menu items "Not started1", "HighShift+1", "New taskc", "DayD";
  bar buttons "Status S", "Trash Ctrl+Backspace"; "Open ↵"; the search option "… ↵"; the project
  picker dialog "Move M". Fix: `aria-hidden` the `<kbd>` and put the key in `aria-keyshortcuts`.
- Rows read as everything they contain: "Status: Not started Reply to … Priority: High Dec 15";
  a note row reads its whole excerpt, including raw "[!NOTE]". Fix: `aria-labelledby` the title
  (plus the due date), with the rest as `aria-describedby` if wanted.
- Focus's subtasks badge is "1 of 2 1/2" and a Tab stop. Tasks' is "Subtasks, 1 of 2 done" with
  tabindex −1. Same component, two branches: `TaskRow.tsx:~520-552`.

##### KS4. Too many Tab stops inside lists and boards; rows inconsistent [ran]

- In task rows, the scheduled, linked-note and project pills (`EntityPill`) have tabindex 0,
  while status, priority and subtasks have −1. Tab walks through every drawn pill before it
  leaves the list: 29 Tabs from row 2 to the selection bar. Fix: `tabIndex={-1}` on the
  `EntityPill`s in `TaskRow.tsx:~554-590`, so the row stays one stop (its keys already reach
  them). Hover/focus spreading still works with focus inside.
- Board: every card is a Tab stop, plus each column's scroll viewport, while lists use a roving
  row. The project overview's Notes rows are each a Tab stop (`ProjectOverview.tsx:498`). The
  To schedule items are `li[tabindex=0]` with no role.

##### KS5. Focus indicators that aren't the system ring [ran]

- Home's meeting rows: a 1px neutral-500 inset (`HomeRow.module.css:19-22`). The list rows use a
  1px accent inset, and controls use the 2px accent ring. Capture: [home-row-focus](review-4.3-home-row-focus.png).
- "Add subtask"/"Add task" in the task page and sheets: 1px neutral-500 at 70%
  (`src/renderer/components/detail/TaskComposer/TaskComposer.module.css:102-105`). Capture:
  [taskpage-add-subtask-focus](review-4.3-taskpage-add-subtask-focus.png).
- The due picker's quick picks show focus with the hover tint only (`--item-hover`, about 1.1:1
  against the popover). The calendar days below them get the ring. Fails 1.4.11 for a focus
  indicator: `src/renderer/components/ui/DatePicker/DatePicker.module.css:70-79`. Capture:
  [due-picker-quickpick-focus](review-4.3-due-picker-quickpick-focus.png).
- [code] (Counted in 4.4, A.6.) 24 stylesheets still use the old `0 0 0 3px color-mix(var(--ring) 50%)` grey ring (editor
  toolbars, Tabs, Breadcrumb, MentionRow, LinkedTaskRow, DraftTaskRow, TaskNoteCard, AddSlot,
  DetailSection, CalendarView, CalendarUpNext, WorkspaceListItem, …). A 50% neutral-500 is about
  2:1 on white, under 1.4.11's 3:1. List: `grep -rln "var(--ring) 50%" src/renderer`.
- The ring itself fades in over 100ms (`transition: box-shadow 0.1s` on Button), but motion.md
  says "Focus ring: none: it appears at once". Nit-level, but it is why some rings read as missing
  at the first frame.

##### KS6. Unnamed popups [ran]

- No accessible name: the Due menu (row `d`), the title bar's New menu, the calendar's View menu,
  the due/date picker popover (a `dialog` with no name: `SetDueDateButton.tsx:48`,
  `TaskProperties.tsx:610`), and the search listbox. Status and Priority menus are named. Fix: add
  an `aria-label` ("Due date", "New", "View", "Due date").

##### KS7. Ambiguous "Connect" and "Create" buttons [ran]

- Integrations index: two buttons both named "Connect" (`IntegrationsPage.tsx:112`). First-run
  Home's "Get started": "Connect", "Connect", "Create" (`HomeSections.tsx:278`). The provider page
  already says "Connect Google Calendar". Fix: `aria-label={`Connect ${provider}`}`, "Create a
  project".

##### KS8. Row-level keys aren't shown on the row's own controls [ran]

- The status glyph and priority icon on a task row are icon-only buttons with no tooltip, so
  S/P aren't shown where you point. (They are shown on the selection bar and as 1/2/3 in the
  menu.) The task page rail's pills have no tooltip and the task page binds no S/P/D/M. If that
  is intended, say so in pages.md. Fix: a `Tooltip` with "Status S" / "Priority P" on the row
  glyphs (`TaskRow.tsx:~400-440`).

##### KS9. Selection bar motion: opacity lags the rise by about 110ms [ran, under Xvfb]

- On entry, the bar rises its 12px while still invisible (opacity 0 until ~130ms) and then fades
  in place. On exit it visibly sinks 12px at full opacity, then fades: about 210ms in all against
  motion.md's 100ms. `getAnimations()` shows Motion's WAAPI opacity animation starting with a
  negative currentTime (startTime about 100ms ahead) while `y` runs on the JS loop.
- Under reduced motion, the exit snaps the bar 12px down at full opacity and then fades (170ms),
  which is a visible jump.
- **Cause:** `src/renderer/components/lists/SelectionBar/SelectionBar.tsx:86-125`.
- **Caveat:** this was measured in Electron under Xvfb with software compositing. Check it on real
  hardware before acting. If it reproduces, animate opacity and y together (one transition object,
  or `type: 'tween'` without WAAPI), and drop `y` when `useReducedMotion()` is true.

##### KS10. Keyboard drag alternative is there but not explained [ran]

- To schedule: dragging works with the mouse. "To schedule" fades out in about 100ms as the drag
  starts and back in about 100ms after the drop (spec says 150ms back), and the count dropped
  9→8. The keyboard path also works: Enter on an item opens its card, which has "Schedule". But
  the only hint is "Drag a task onto the week to give it a time." Also, its group headings read
  "Overdue1", "This week7", with no gap between label and count.
  (`features/calendar/components/schedule/ToSchedule.tsx`)

##### KS11. The app has no Motion setting [ran + code]

- Preferences has Theme, Time format, Start page, Reopen last page and Confirmations. There is no
  Motion option. `:root[data-motion='reduce']` (`tokens.css:644-658`, `HomeBackdrop.module.css:108`,
  `Sidebar.module.css:360`) is only set by Storybook's toolbar (`.storybook/preview.tsx:53-61`).
  `HomeBackdrop.module.css:80` says "the system's or the app's (`data-motion`)". Either add the
  setting (settings file, "All workspaces", sets `data-motion` and `MotionConfig
reducedMotion="always"`), or reword the comments so they don't promise one.

#### Nits

- The views group: Tab lands on its first item ("Open"), not the pressed one ("All"). Menus
  opened with Enter start on the first item, not the checked one (calendar View: Day, not Week).
- When an Enter-opened menu or picker closes on Esc, Base UI marks it `data-instant`: no
  open/close transition. That is fine for accessibility; it just isn't motion.md's 150/100ms.
- Row keys D and M select the focused row first (as documented in `list-commands.ts:57-60`).
  After Esc closes the picker, that selection stays, so it takes a second Esc.
- The project picker (M) doesn't mark the current project (no check, no `aria-checked`) when
  one task is targeted.
- `Leaving`'s `aria-label` is a prop ("Selected tasks/projects/notes/items"). That's good.
- The search's active option has `aria-activedescendant` but no `aria-selected="true"` (Base UI
  Autocomplete). Check with VoiceOver, which sometimes needs it.
- Headings contain buttons: the Focus and Notes group headings read "Collapse In progress In
  progress 5 Add task to In progress". Put the buttons outside the heading element. Heading levels
  jump 1→3 on the task page; "Properties" and "Linked" are plain text.
- The count after a section heading ("Meetings 2", "Mentioned in 2", "Up next 4") is a loose
  number. Fold it into the heading with `aria-label` or visually hidden text ("2 meetings").
- Trash's grid has a `<p>` ("Items in the trash are kept…") as a direct child of the grid.
- The sync status is `role="status"` wrapping a button (`SyncStatus.tsx:127`). A live region
  around a control is odd; put the status on the text only.
- Onboarding: "What's a workspace?" is a disabled button that does nothing; remove it until it works.
- Provider page: "Integrations" back is `a[role=button]` but navigates; leave it a link.
- At 200%: the calendar's today badge ("14") is clipped by its column, a notes row's "20h ago"
  is cut at the right edge, and the search's type filters cut off "Events". Task row pills
  stack and hide their text (by design: they spread on hover or focus, and the accessible names are
  complete).
- Shortcut casing: menus show "c", "n", "s", while the bar and calendar show "S", "D", "W".

#### Passed (checked in the app)

- **Focus ring:** title bar, sidebar, toolbar buttons, pills, dialogs, menus, settings controls,
  integration rows, calendar events and to-do checkboxes all show the 2px accent ring with a gap,
  in light and dark (dark: `rgb(43,127,255)` with a `#0a0a0a` gap). List rows show a 1px accent
  inset.
- **Esc:** it closes menus, pickers (a picker inside a dialog closes alone, and the dialog stays),
  dialogs, alert dialogs, the search palette, To schedule, the sidebar drawer and sheets. Focus
  returns to the opener (row, card, pill, "To schedule" button, the element before search).
- **Menus and pickers from the keyboard:** Status, Priority, Due, Move (searchable listbox with
  `aria-activedescendant`), New, Display (Layout switch with ←/→ and Space, Group/Sort comboboxes),
  calendar View, and the date picker (Tab to the quick picks and the month grid).
- **Single keys:** S/P/D/M work on a focused task row and a focused card. Selecting with x,
  Shift+↓ and Ctrl+A, and clearing with Esc, works on Tasks, Focus, Projects, Notes, Trash and a
  project's Tasks and Notes tabs (Linux binds `mod` to Ctrl; ⌘/Meta+A does nothing there, as it
  should). C opens New task; N creates a note and opens it. Calendar D/W/M switch views, T goes
  to today, ←/→ step, and the View menu shows D/W/M/T. The shortcuts dialog (?) lists them.
- **Labels:** the alert dialogs are named and described, with focus on Cancel. Dialogs are named
  ("New task", "Search", "Keyboard shortcuts"). The sheets are named dialogs ("Task", "Event",
  "Note") whose title is a textbox inside a heading. The selection bar is a named toolbar with an
  `aria-live` count. Settings radios and switches are named. The onboarding name error is linked
  with `aria-describedby`.
- **Sidebar figures:** "Focus" carries `aria-description="12 tasks in focus"` and "Calendar"
  carries "Next meeting at 11:00 AM", with the figures `aria-hidden`. The current page has
  `aria-current="page"`. (aria-description is ARIA 1.3: Chromium exposes it; check VoiceOver.)
- **Reduced motion** (`emulateMedia({reducedMotion:'reduce'})`): every duration token goes to 0s
  and the scale/shift tokens go to 1 or 0px. The sheet column and dialog appear in their final
  state on the first frame. The New menu is opaque one frame after it mounts. The views thumb
  jumps (one intermediate frame). End states match.
- **Motion vs motion.md:** the sheet column opens in about 250ms with the page narrowing in the
  same frames (`main` width tracks the column), and closes in about 200ms. The dialog rises 8px
  from 97% in 200ms. Click-opened menus grow from 96%/4px in about 150ms. The views thumb moves in
  about 200ms. To schedule fades as the drag starts. Menus, dialogs and sheets use CSS
  transitions (`animation: none`), so they can be interrupted.
- **200%:** Home, Settings, Integrations, Trash, the create dialog, search, the sidebar drawer
  and the board sheet (overlay at 480px) all reflow without page-level horizontal scroll.

#### Not checked, or only partly

- **A real screen reader (VoiceOver/NVDA):** none in this container. Everything about
  announcements comes from Chromium's accessibility tree (`ariaSnapshot`), not from speech.
- **Home's task rows:** at the pinned 10:40 Home shows meetings, so I didn't exercise Home's task
  rows (which deliberately don't select) beyond their markup in code.
- **Board drag** (pick up, drop, keyboard Space/←/→): only the To schedule drag was run. The motion
  of lifting and dropping a card and dnd-kit's keyboard sensor weren't timed.
- **The calendar's week-step slide and month view at 200%**: week stepping was keyed but not
  frame-sampled.
- **Linear's provider page** (API key path), **import/export** and **workspace switching** were not
  driven.
- **Timings are from software rendering under Xvfb**: treat ±1 frame as noise, and see the S9
  caveat.
- **Couldn't reproduce:** once, `g s` from Calendar didn't navigate (after a click on an empty
  slot and Esc). Retried three ways and it worked each time.

## 4.4 Consistency audit

**How:** greps over `src/renderer` (outside `screens/Proposals` and `QuietBase.module.css`, which 4.6 deletes) for each item on the plan's list, each hit read in context; then the plan's "Phase 3, across pages" list walked through the code page by page, with the keyboard findings above checked in the app.

### Part A: what the system replaced

#### A.1 `border-bottom` / `border-top` dividers

Most hits are allowed: the hairline under a picker's search (`DropdownMenu` `.search`,
`DatePicker` `.search`, `Input` `.bare`, `Command` input), the command palette's and "To schedule"'s
foot (`Command.module.css:271`, `ToSchedule.module.css:98`), `SettingsGroup`'s inset hairlines
(2.9), calendar grid lines, editor table cells, and the vendor `tiptap.css` gap cursor (overridden
in `EditorContent.module.css:300`). These are not:

- **Dialog header and footer bands:** `features/calendar/components/scheduling/ScheduleTimeDialog.module.css:37-42`.
  The header has `border-bottom` and the footer `border-top`. The dialog rule is "No footer band:
  space separates them" (building-blocks, Dialogs). **Should fix:** drop both borders and separate
  the parts by padding (`space-4`), as `CreateDialog` does.
- **Row dividers in a boxed list:** `features/settings/components/SettingsPage.module.css:19-40`
  (the import summary's issues list, used in `features/settings/hooks/use-transfers.tsx:123`). It
  draws a `1px var(--border)` box, then a full-width `border-top` between rows (`.issue + .issue`).
  This is the old bordered table. **Should fix:** draw the rows on `field-fill` with the
  `control-edge` ring, as `SettingsGroup` does, and either no divider or `SettingsGroup`'s inset
  hairline. Better still, reuse `SettingsGroup`.
- **Boxes and lines in create dialogs:** `features/projects/components/create/CreateProjectDialog.module.css:23,31`
  (a line above the description, plus a `1px var(--border)` box around the tasks) and
  `components/detail/CreateDialog/CreateDialog.module.css:97,206` (the line above the description).
  Lines are "the last resort" (principle 2). **Nit:** use the space (`space-6`) alone, and draw the
  tasks box as a field (`field-fill` + `control-edge`).
- **Toolbar line:** `features/calendar/page/CalendarPage.module.css:9`. A `border-top` divides the
  calendar's toolbar from the grid. It is the only list or grid page that draws a line under its
  toolbar. **Nit:** drop it, or say in `pages.md` why the calendar keeps it.
- **Dead variant:** `components/ui/Tabs/Tabs.module.css:122`. The `line` variant's underline is
  still there, but `Tabs` is not used by the app (see A.7). **Nit:** remove it with the component.

#### A.2 Dark mode: lifted things held up by a white edge

The token values are within the system. `control-edge` is white 6% and `-hover` is 9% (as
building-blocks specifies). `shadow-panel`'s ring is 6.5%, the panel ring that building-blocks rule
6 asks for. `--edge` (`foreground` 8%) works out to about white 6.6% on `neutral-950`. The problem
is that some floating or raised layers still use the pre-Quiet recipe: a `1px var(--edge)` border
plus `shadow-md` or `shadow-2xl`. Those shadows are black 10% and 25%, close to invisible on
near-black, so in dark the edge alone holds the layer up.

- **Editor overlays (should fix):**
  - `components/editor/FormatToolbar/FormatToolbar.module.css:8-12`
  - `components/editor/LinkToolbar/LinkToolbar.module.css:11-15`
  - `components/editor/TableHandle/TableHandle.module.css:8-11`

  Each is `border: 1px solid var(--edge)` with `background: var(--dialog)` and
  `box-shadow: var(--shadow-md)`. Building-blocks rule 4 says overlays are the one glass. Fix: use
  `--overlay` with the backdrop blur, and `--shadow-overlay`, as `Popover` and `DropdownMenu` do.
  Drop the border and `shadow-md`.

- **Sidebar drawer (should fix):** `components/shell/WorkspaceShell/WorkspaceShell.module.css:371-375`
  is `1px var(--edge)` plus `--shadow-2xl`. The README says the drawer "is drawn as a floating sheet
  is". Fix: use `--shadow-dialog` (or `Sheet`'s floating shadow) and drop the border.
- **Raised cards (should fix):**
  - `components/detail/TaskComposer/TaskComposer.module.css:9`
  - `components/onboarding/WorkspaceListItem/WorkspaceListItem.module.css:8`
  - `components/ui/Card/Card.module.css:8`
  - `components/ui/Skeleton/CardSkeletons.module.css:7`
  - `components/ui/Skeleton/Skeleton.module.css:20`

  Each is a `var(--card)` fill outlined by `var(--edge)`, with no seating shadow (TaskComposer adds
  `shadow-control`). Fix: move them to the card recipe (`board-card` + `board-card-edge` +
  `shadow-board-card`), or to the field recipe (`field-fill` + inset `control-edge`), whichever the
  guide calls them.

- With those gone, `shadow-md` (4 uses) and `shadow-2xl` (1) can be deleted from `tokens.json`. The
  README already calls them leftovers ("remain for the few floating layers phase 2 hasn't reached").

#### A.3 Page-local pill and button styles

- **Show more:** `features/notes/components/detail/NoteTasksPill.tsx:103` with
  `NotePage.module.css:38-51`. "Show more" in the tasks popover is a raw `<button>` restyled
  page-locally (border 0, `background: none`, 24px, `cursor: pointer`). It has no hover fill and
  draws the browser's default focus outline, not the system ring. The same label in a task group
  uses `<Button size="sm" variant="ghost">` (`TasksGroups.tsx:300`). **Should fix:** use
  `<Button size="sm" variant="ghost">` and delete `.more`.
- **Colour tile:** `features/projects/components/colour.tsx:71` with `ProjectPage.module.css:12-34`.
  The colour tile is a raw `<button>` with its own hover tints and
  `outline: 2px solid var(--ring)`, the old neutral outline, not `shadow-focus`. **Should fix:**
  keep the tile as a component in `components/entities` (it is the project's identity tile, also
  drawn in `CreateProjectDialog`), with `box-shadow: var(--shadow-focus)` on `:focus-visible` and a
  guide.
- **Pill-shaped inline field:** `sheets/EventSheet.module.css:25-41` (`.inline`, the location and
  meeting link fields). It is a 24px pill-shaped field with `radius-md` (6px, not a capsule or a
  field's 8px) and `item-hover` (a glass token) on the panel. **Should fix:** use `Input`'s `bare`
  or `ghost` form, or add an "inline" size to `Input` with `--hover` on the panel and `radius-lg`.
- **Restyled destructive ghost:** `shared/components/Trashed.module.css:22-25` greys `Delete
forever` (a `destructive-ghost` `Button`) to `muted-foreground` until hover, overriding the
  component's colour from a page. **Nit:** make it a documented `tone="muted"` on `Button`, as
  `IconButton` has.
- **Copied selection-bar code:** `MenuAction` is copied in
  `features/tasks/components/views/TasksSelectionBar.tsx:39-71` and
  `features/projects/components/views/ProjectsSelectionBar.tsx:47-79`. The project status options
  are copied in `ProjectsSelectionBar.tsx:37-43` and `features/projects/components/ProjectStatusPill.tsx:15-21`.
  **Nit:** move `SelectionBarMenuAction` into `components/lists/SelectionBar`, and export one
  `PROJECT_STATUS_OPTIONS` (or a `ProjectStatusMenuContent`) from `components/entities/StatusMenu`.

#### A.4 Hard-coded colours and sizes

**Colours.** No `#hex`, `rgb()` or named colours in any `*.module.css` outside `tokens.css`.

- `ProviderLogo/marks.tsx` uses brand colours, which is allowed.
- `shared/lib/workspace/colors.ts:8-15` duplicates the six swatch 500 steps as stored `#rrggbb`. The
  values match `tokens.css` (red-500, amber-500, emerald-500, blue-500, indigo-500, pink-500).
  **Nit:** generate `SWATCH_HEX` with `npm run tokens`, as `src/common/theme.ts` is, so a token
  change can't drift.
- **Wrong token for the editor's table selection (should fix).** It uses `--swatch-blue`, a user
  entity colour, instead of `--accent` / `--accent-tint`:
  - `components/editor/EditorContent/EditorContent.module.css:224,320`
  - `components/editor/TableHandle/TableHandle.module.css:37-39,51-53`
  - `components/editor/TableSizePicker/TableSizePicker.module.css:28-32`

  That breaks "blue for selection" in light, where `accent` is blue-600 and the swatch is blue-500.

**Font sizes in px instead of `var(--text-sm)` (should fix):**

- `components/editor/TableToolbar/TableToolbar.module.css:14` (13px)
- `components/editor/FormatToolbar/FormatToolbar.module.css:65` (13px), `:74` (15px, should be `--text-md`)
- `components/editor/TableSizePicker/TableSizePicker.module.css:37`
- `components/editor/EditorContent/EditorContent.module.css:104,154`
- `components/editor/CodeBlock/CodeBlock.module.css:60`
- `components/lists/ListToolbar/ListToolbar.module.css:46`
- `components/ui/Card/Card.module.css:27`: a `22px` line height.
- `components/calendar/CalendarView/CalendarView.module.css:417`: a `14px` line height.

**Radii in px (nit):**

- `components/ui/Skeleton/Skeleton.module.css:16`: `4px`, should be `--radius-check` or `--radius-md`.
- `sheets/EventSheet.module.css:68`: `2px`, should be `--radius-xs`.
- `components/entities/WorkspaceTile/WorkspaceTile.module.css:11,22`: `16px`, should be `--radius-2xl`.
- `components/editor/FormatToolbar/FormatToolbar.module.css:82`, `EditorContent.module.css:323`,
  `editor/TableControls.module.css:15`: `1px`.

**Hard-coded px per file** (non-hairline values outside comments):

| Count | File                        |
| ----- | --------------------------- |
| 27    | `CalendarView.module.css`   |
| 21    | `TaskRow.module.css`        |
| 18    | `EventBlock.module.css`     |
| 13    | `ThemePicker.module.css`    |
| 13    | `EditorContent.module.css`  |
| 12    | `Tabs.module.css`           |
| 10    | `WorkspaceShell.module.css` |
| 10    | `FormatToolbar.module.css`  |
| 10    | `CreateDialog.module.css`   |

Most are geometry that has no token (grid gutters, guide lines, the 3px colour bar). These are the
ones a token already covers:

- `CalendarView.module.css:72,76,100`: `36px`/`32px` min-heights should be `--row-height` and
  `--group-height`. `:101` has `8px`, which should be `--space-2`. `:317-318,413-414` have
  `22px`, which should be `--pill-sm`.
- `components/lists/ListRow/ListRow.module.css:19`: `8px` should be `--space-2`.
- `features/search/components/SearchDialog.module.css:11,18,25`: `32px`, `8px` and `16px` should
  be `--space-8`, `--space-2` and `--icon-md`.
- `features/calendar/components/schedule/ToSchedule.module.css:14`: `380px` should be
  `--pill-popover-width`.
- `sheets/EventSheet.module.css:31`: `24px` should be `--control-sm`.
- `features/home/page/Home.module.css:19-20`: the logomark's `44px` and `20px`. There is no
  `space-5` gap token; consider `Logomark size="lg"`.
- `features/projects/components/detail/ProjectPage.module.css:15-16,152,156`: `40px`, `24px` and
  `32px` should be `--control-lg` for the tile, plus `--control-sm` and `--group-height`.
- `features/calendar/components/scheduling/ScheduleTimeDialog.module.css:48`: a `2px` gap should be
  `--space-0-5`.
- **Hand-written focus rings.** `0 0 0 2px var(--panel), 0 0 0 4px var(--focus-ring)` is written
  out in place of `var(--shadow-focus)` in:
  - `BoardCard.module.css:71`
  - `ProjectCard.module.css:33`
  - `NoteCard.module.css:37`
  - `WorkspaceButton.module.css:29`
  - `SyncStatus.module.css:40`
  - `ThemePicker.module.css:67`
  - `CalendarView.module.css:371-372`
  - `EventBlock.module.css:50,136,219`

  **Nit:** use the token.

**Inline styles in app code (nit):**

- `features/settings/components/GeneralSettings.tsx:81` (`width: 220`)
- `features/home/components/HomeSections.tsx:208,210` (`96`, `36`)
- `features/tasks/components/create/CreateTaskDialog.tsx:331` and
  `features/calendar/components/create/CreateEventDialog.tsx:254` (`color: var(--muted-foreground)`
  inline; use `Icon tone`/a class)

The `components/screens/*` stories have many inline px values; they are story-only.

#### A.5 Non-concentric radii

The menu set is correct. `DropdownMenu` is 12px with 4px padding and 8px items. `Command` is a
16px dialog with 8px list padding and 8px items. `SelectionBar`, `ToggleGroup` and `Toast` are
capsules. These are not:

- **Pill popover rows:** `components/detail/PillPopover/PillPopover.module.css:5` (4px padding in a
  12px overlay) holds `LinkedTaskRow` (`components/lists/LinkedTaskRow/LinkedTaskRow.module.css:17`)
  at `radius-md` (6px). It should be 12 − 4 = 8. The same 6px rows sit in `MentionList`
  (`MentionList.module.css:14`) and `MentionRow.module.css:13`, while every other row is
  `radius-lg` (TaskRow, ListRow, HomeRow; README "Corners nest: `radius-lg` rows"). **Should fix:**
  set `radius-lg` on `LinkedTaskRow`, `MentionRow`, `DraftTaskRow` (`:17`) and `QuickAddRow` (`:18`).
- **Scheduled times popover:** `features/tasks/components/detail/ScheduledPill.module.css:12,21`.
  Its list has 4px padding in a 12px popover, but `.row` is `radius-md` (6px). **Should fix:**
  `radius-lg`.
- **Format toolbar:** `components/editor/FormatToolbar/FormatToolbar.module.css:9,32` is an 8px
  toolbar with 4px padding and 6px buttons (8 − 4 = 4). `LinkToolbar` is the same (`:12,25,53`).
  **Should fix** this with A.2: make them overlays at `radius-xl` (12) with 4px padding and
  `radius-lg` (8) buttons, as a menu is.
- **Project page skeleton:** `features/projects/components/detail/ProjectPage.module.css:141-143`.
  The skeleton's tab bars are `radius-md`, but the tabs they stand for are capsules (`ToggleGroup
variant="views"`). **Nit:** `radius-full`, or the page shifts its corners when it loads.

#### A.6 Old token aliases and dead tokens

**`--row-selected` vs `--hover` (should fix).** Two tokens do one job, against principle 7.
`TaskRow`, `ListRow`, `HomeRow`, `PropertyRow` and `BoardColumn` hover with `--hover`
(white 4% / black 4%) and select with `--accent-tint`. Eight components still hover with
`--row-selected` (foreground 5% / neutral-950 5%):

- `components/detail/DetailSection/DetailSection.module.css:56`
- `components/detail/AddSlot/AddSlot.module.css:25`
- `components/detail/TaskNoteRow/TaskNoteRow.module.css:23`
- `components/lists/MentionRow/MentionRow.module.css:22`
- `components/lists/LinkedTaskRow/LinkedTaskRow.module.css:26`
- `components/lists/DraftTaskRow/DraftTaskRow.module.css:22`
- `components/lists/QuickAddRow/QuickAddRow.module.css:29,33`
- `components/onboarding/WorkspaceListItem/WorkspaceListItem.module.css:44`

Fix: replace with `--hover` on the panel, or `--item-hover` where the row is on glass (LinkedTaskRow
in `PillPopover`). Then delete `row-selected` and `row-selected-foreground`, which is used nowhere.
The README still describes the old model and must change with it:

- `docs/design-system/README.md:113-114` and `:258`: "take `row-selected` on hover and when
  selected".
- `:264`: "selected (`row-selected` with `row-selected-foreground` titles)".

**`--ring` vs `shadow-focus` (must fix where noted).** The README (`:117-118`) says `ring` is "the
neutral focus outline of the components not yet moved to `shadow-focus`". 29 CSS files still use
it, against 11 that use `shadow-focus`. Most of them draw focus as a halo alone:
`box-shadow: 0 0 0 3px color-mix(… var(--ring) 50%, transparent)`. That is neutral-500 at 50%
alpha, about **1.9:1** against `neutral-950` in dark and about **2.0:1** against white in light.
That is under the 3:1 non-text contrast WCAG 1.4.11 asks of a focus indicator, and under the
plan's 4.2 check ("focus … at 3:1"). Halo-only, so **must fix**:

- Editor:
  - `components/editor/FormatToolbar/FormatToolbar.module.css:55`
  - `components/editor/TableToolbar/TableToolbar.module.css:30`
  - `components/editor/Callout/Callout.module.css:45`
  - `components/editor/CodeBlock/CodeBlock.module.css:40`
  - `components/editor/ColourMenu/ColourMenu.module.css:27`
  - `components/editor/TableHandle/TableHandle.module.css:85`
  - `components/editor/TableMenu/TableMenu.module.css:37`
  - `components/editor/TableSizePicker/TableSizePicker.module.css:15`
- Detail:
  - `components/detail/DetailSection/DetailSection.module.css:60`
  - `components/detail/CarriedTasksLine/CarriedTasksLine.module.css:38`
  - `components/detail/TaskNoteRow/TaskNoteRow.module.css:26`
- Lists:
  - `components/lists/LinkedTaskRow/LinkedTaskRow.module.css:30,54`
  - `components/lists/MentionRow/MentionRow.module.css:26`
  - `components/lists/MentionList/MentionList.module.css:25`
  - `components/lists/DraftTaskRow/DraftTaskRow.module.css:25`
- Other:
  - `components/onboarding/WorkspaceListItem/WorkspaceListItem.module.css:48`
  - `components/calendar/CalendarView/CalendarView.module.css:402`

Fix: `box-shadow: var(--shadow-focus)` on controls. On rows, use the TaskRow/ListRow row-focus
recipe (`inset 0 0 0 1px color-mix(in oklab, var(--focus-ring) 70%, transparent)` with the hover
fill).

These have a solid `--ring` border or outline as well, which passes, but they are still off-system
(**should fix**: move them to the accent):

- `HomeRow.module.css:21`
- `QuickAddRow.module.css:34`
- `TaskComposer.module.css:104`
- `TaskNoteCard.module.css:17`
- `AddSlot.module.css:30`
- `editor/EntityPillView.module.css:12`
- `ScrollArea.module.css:31`
- `Tabs`
- `Breadcrumb`
- `ProjectPage.module.css:32`

Home's rows ring neutral grey while every other list rings the accent. Once nothing uses `--ring`,
delete it.

**Other legacy aliases still referenced:**

| Alias                | Where                                                                                                                        | Should become                                                                      | Severity   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------- |
| `--sidebar-primary`  | `components/entities/WorkspaceTile/WorkspaceTile.module.css:12`                                                              | `--primary`, or the tile's own swatch tile                                         | should fix |
| `--secondary`        | `components/ui/Badge/Badge.module.css:50`                                                                                    | `--control-fill`, since badges are on the control surface per Badge's own docblock | should fix |
| `--input`            | `TableToolbar.module.css:39`, `Tabs.module.css:57`, `ProgressRing.module.css:10`, `Progress.module.css:14`                   | a track token, e.g. `--switch-off`, or a new `progress-track`, documented          | should fix |
| `--muted` / `--card` | the editor (code, table handles), `Kbd`, `AccountRow`, `EventBlock`, `Box`, `CalendarUpNext`, `TaskNoteCard`, `TaskComposer` | defined in the README surfaces table, so legitimate                                | none       |

**Dead tokens** (defined in `tokens.json` and generated into `tokens.css`, but read by no CSS, TS or
`tokens.ts` consumer). **Should fix:** delete them, or document why they are kept.

- `input-fill`
- `pill-fill`, `pill-fill-hover`
- `row-selected-foreground`
- `shadow-pinned`, plus `pinned-shadow`, which only feeds it. The README (`:199`) still says it sits
  under the sidebar's pinned header.
- `status-in-progress-tint`, `status-completed-tint`, `status-overdue-tint`
- `swatch-{red,amber,green,indigo,pink}-tint` (only `swatch-blue-tint` is read, by
  `TableSizePicker`)
- `text-title-section` (+ `-leading`), though the README lists it as the section title size
- `tracking-widest`
- `platform-github`
- `row-height-comfortable`: the README says it is "for a density setting"; no such setting reads it.

#### A.7 Components without a guide or stories, and guides without a component

There are 134 component folders and 127 guides. Every folder outside `components/layout/*` has a
guide, and no guide names a missing component. The `layout/*` utilities are exempt by the README.
`layout/VisuallyHidden` is the only folder without stories, and it is exempt.

Components with a guide and stories but **no use in the app**. **Should fix:** delete them with
their guide and stories, or record why they are kept.

- `components/ui/Breadcrumb`. CLAUDE.md says "There are no breadcrumbs". Its focus halo is also one
  of the failing ones above.
- `components/ui/Tabs`. `ProjectTabs` uses `ToggleGroup variant="views"`; `ToggleGroup.tsx:65`
  still says "For page sections use `Tabs`".
- `components/ui/ButtonGroup`
- `components/calendar/CalendarUpNext`
- `components/lists/QuickAddRow`. The README "One grid" (`:259`) still lists it among the rows that
  keep TaskRow's geometry.
- `components/lists/EmptyGroupRow`. Building-blocks describes empty groups as this row ("No tasks
  in ML Platform" + "+ Add task"), but no list draws it. Either wire it into grouped `TaskList` or
  update the building-blocks and README text.

**The README contradicts the tokens and decisions (should fix, as the README is the system's
source of truth):**

- `:193` and `:409` give `home-max-width` as 800px; the token and the Home section (`:274`) say 720px.
- `:258` gives `group-gap` as 12px; the token and `:189` say 8px.
- `:426` says "Buttons use title case ("New Task" …)". Decided (3.10) says buttons are in
  sentence case.
- `:258` and `:264`: the row-selected model (A.6).

#### A.8 Icons

- No file outside `src/renderer/components/ui/icons.ts` imports `@hugeicons/*` or `lucide`.
- `website/src/lib/icons.ts`: all eleven shared names (`Home`, `Tasks`, `Notes`, `Projects`,
  `Calendar`, `Search`, `Board`, `Download`, `Enter`, `ArrowRight`, and `NotStarted`→`Circle`) point
  at the same glyphs as `icons.ts`. Both packages are on `@hugeicons/core-free-icons ^4.4.0`.
- **Two names for one glyph (nit).** `Folder` and `Projects` are both `Folder01Icon`
  (`icons.ts:203,286`). `TaskDetailMenu.tsx:186` uses `Folder` for "Change project…", while every
  other project action uses `Projects`. Use `Projects`, and keep `Folder` for the file system (Show
  in Finder) only.
- **Inconsistent "Open" icon (should fix).** The projects row menu's in-app "Open" uses
  `OpenExternal` (`features/projects/components/views/ProjectsContextMenu.tsx:53`). The task row
  menu's "Open task" uses `Open` (`TaskMenus.tsx:197`). `OpenExternal` should mean leaving the app
  (Open in Linear). Use `Open`.

### Part B: across pages (the plan's "Phase 3, across pages")

#### B.1 One way to act on a thing

| Property         | Pill (page, sheet, create)               | Row "…" / context menu                            | Key (list, board)              | Selection bar            |
| ---------------- | ---------------------------------------- | ------------------------------------------------- | ------------------------------ | ------------------------ |
| Task status      | `StatusMenu`                             | `StatusMenuContent`                               | S opens the row's `StatusMenu` | `StatusMenuContent`      |
| Task priority    | `PriorityMenu`                           | `PriorityMenuContent`                             | P                              | `PriorityMenuContent`    |
| Task due date    | `DatePicker` (quick picks + month)       | `DateItems` (Today, Tomorrow, Next week, No date) | D, bar's `DateItems`           | `DateItems`              |
| Task project     | `ProjectPickerItems`                     | **missing**                                       | M, bar's `ProjectItems`        | `ProjectItems`           |
| Task link        | `TaskLinkPicker`                         | **missing**                                       | none                           | none                     |
| Project status   | `ProjectStatusPill` (`ValueMenuContent`) | **missing**                                       | S, bar                         | copy of the same options |
| Project due date | `DatePicker` in `DateRange`              | **missing**                                       | D, bar's `DateItems`           | `DateItems`              |

Status, priority and project are consistent where they exist. These differ:

- **Dates have two pickers (should fix).** A pill opens `DatePicker`: quick picks from
  `pickerQuickPicks`, with This weekend, each with the day it lands on, plus the month.
  Every other entry point opens `DateItems` (`features/tasks/components/menus/TaskMenus.tsx:89-108`):
  - the task row menu's Start date › and Due date ›
  - the D key
  - the tasks and projects selection bars (`TasksSelectionBar.tsx:132`, `ProjectsSelectionBar.tsx:129`)

  `DateItems` offers three quick dates from `defaultQuickPicks`, no This weekend, no day hint, the
  same `Calendar` icon on each, and **no way to pick an arbitrary date**. From a list, the board or
  a selection, you can't set "Jul 14" without opening each task. Fix: make the submenu and bar
  popups render `DatePicker` (in a `DropdownMenuSubContent` / popover at `picker-width`), or at
  least add `pickerQuickPicks` and a "Pick a date…" item that opens it.

- **The task row menu lacks project and link (should fix).** `TaskMenuItems` (`TaskMenus.tsx:191-261`),
  which rows, board cards and subtasks share, has no "Move to project ›", though
  `ProjectSubmenu` exists in the same file and notes' row menus use it (`NoteMenus.tsx:226`). It
  has no "Link to ›" either, though M and the bar move tasks and the task's "…" links. Fix: add
  `ProjectSubmenu` (disabled for synced tasks) after the dates, and a Link to › submenu with
  `TaskLinkPicker`'s rows.
- **The projects row menu lacks status and due date (should fix).** It has only Open, Favorite and
  Move to trash (`ProjectsContextMenu.tsx:49-76`), while S/D and the bar change status and due
  date. Fix: add Status › (the `ProjectStatusPill` options as a submenu) and Due date ›.
- **One action, five names (should fix).**
  - The project action is "Move to project" (keymap and `ProjectSubmenu`), "Move" (bars),
    "Change project…" / "Add to project…" (task "…", `TaskDetailMenu.tsx:186`) and "Change project"
    (note menus).
  - The date action is "Due" (bars, `TasksSelectionBar.tsx:127`, `ProjectsSelectionBar.tsx:124`)
    and "Due date" (row menu, README `:265`).
  - The link action is "Link to event or note…" / "Change linked event or note…" (task "…",
    `TaskDetailMenu.tsx:190`), "Change linked event…" / "Change linked note…" (task properties,
    `TaskProperties.tsx:262`) and "Link to" / "Change link" (notes).

  Fix: one label per action, from the README's "One '…' menu" list ("Link to ›", "Change project ›",
  "Due date"), with the bar's short form recorded there if kept.

- **The calendar card offers an action that always fails (must fix, bug).**
  `features/calendar/components/cards/CalendarItemCard.tsx:338-349` shows **Mark done** for any open
  task, synced ones included. `useTaskActions().setStatus` refuses synced tasks with an
  "external_read_only" error toast (`use-task-actions.ts:60-66`). So on a Linear task the button
  closes the card and shows an error. Every other status entry point disables it for synced tasks
  (`TaskMenuItems`'s `disabled={synced}`, `StatusPill disabled`). Fix: hide it or disable it when
  `isSynced(task)`. Its status glyph and priority row are read-only, so the card is also the one
  place status can't be changed through `StatusMenu` (nit).
- **Subtask keys (nit).** `features/tasks/components/sections/TaskSubtasksSection.tsx:77-84` gives
  the subtasks list S (status) but no `openPicker`, so P, D and M do nothing on a subtask row. Add
  `openPicker` (or the row menus) so the keys match the main list.

#### B.2 Selection on every list

All in-scope lists share the `SelectionBar` component and the checkbox strip (`TaskRow`/`ListRow`):

| List                  | Component     | Notes |
| --------------------- | ------------- | ----- |
| Tasks list and groups | `TaskList`    |       |
| Focus                 | `TaskList`    |       |
| Project › Tasks       | `TasksView`   |       |
| Notes                 | `NoteList`    |       |
| Project › Notes       | `NoteList`    |       |
| Projects              | `ProjectList` |       |
| Trash                 | `TrashList`   |       |

Esc clears through `list.clearSelection` / `board.clearSelection`. ⌘A is `list.selectAll`, which
`TaskList`, `NoteList`, `ProjectList` and `TrashList` implement.

- **The board has no ⌘A and no Shift+↑/↓** (counted as KM8, must fix). `keyboard/default-keymap.ts:192-305`
  (`boardEntries`) binds X and Esc but no `mod+a`, and `board-commands.ts` has no selectAll or
  extend. So ⌘A does nothing on Tasks › Board or a project's Tasks tab in board view. Fix: add
  `selectAll` and `extendSelection` to the board target, and bind `mod+a` and `shift+↑/↓/j/k` in the
  board scope.
- **The clear button shows no key (nit).** It reads "Clear selection" with no Esc
  (`components/lists/SelectionBar/SelectionBar.tsx:180-185`), while every other action on the bar
  shows its key. Pass `tooltip={<>Clear selection <Kbd>Esc</Kbd></>}` (or give `IconButton` a
  `shortcut` prop).
- **Inconsistent "more" menus (nit).**
  - Tasks' "more" has Favorite with no key (`TasksSelectionBar.tsx:156`). Projects shows F on its
    Favorite (`ProjectsSelectionBar.tsx:134`), and the row menu shows "f".
  - Both bars hard-code `"⌘⌫"` for Move to trash, while the other bar keys come from
    `useCommandShortcut`.

  Fix: use `useCommandShortcut('row.favorite')` and `useCommandShortcut('row.trash')` everywhere,
  so a Vim keymap is reflected.

#### B.3 One primary per view

Correct: Home (CaptureBox "Add task"), the create dialogs (task, project, event), Create workspace,
Welcome, and `DateRangePicker` Apply.

- **Dialogs with no primary (should fix).** Their confirm is a `default` button:
  - `features/workspaces/components/ImportErrorDialog.tsx:42-60` ("Open It" / "Choose Another Folder")
  - `features/settings/hooks/use-transfers.tsx:137` ("View Tasks" / "View Notes")
  - `features/integrations/components/LinearConnectDialog.tsx:179-183`: with the API-key method,
    "Check key and connect" drops to `default`
  - `features/calendar/components/edit/ScopeDialog.tsx:79` (a non-destructive "Save")
  - `features/calendar/components/scheduling/ScheduleTimeDialog.tsx:132` ("Done")

  Fix: `variant="primary"` on each dialog's confirm.

- **Two primaries at once (should fix).** On the Integrations index, each row that needs you gets a
  primary Reconnect (`features/integrations/page/IntegrationsPage.tsx:136-145`), so Google Calendar
  and Linear both paused draw two. An integration's page draws one primary per account notice
  (`features/integrations/components/ProviderSections.tsx:112-121`). Fix: primary only on the first
  that needs you, `default` on the rest. Home already folds several into one "Reconnect" link.
- **Cancel's variant differs (should fix).** Building-blocks says "Cancel (default), then the
  action".
  - `default`: the create dialogs and `ConfirmDialog`.
  - `ghost`: `ScopeDialog.tsx:77`, `LinearConnectDialog.tsx:178`, `SignInDialog.tsx:62`,
    `ImportErrorDialog.tsx:38`, the transfers dialog's "Close" (`use-transfers.tsx:135`), and the
    `Dialog.tsx:63` docblock example.

  Fix: `default` everywhere, and fix the docblock.

- **`ScopeDialog` copies `ConfirmDialog` but loses its destructive look (should fix).** Its
  destructive action is a plain `variant="destructive"` without `ConfirmDialog`'s
  tinted-at-rest class (`ConfirmDialog.module.css:115-121`). Fix: build it on `ConfirmDialog`,
  passing `ConfirmDialogChoices` as `children`. `ConfirmDialog` already takes them.

#### B.4 Colour means state, accent means "this one"

Accent use is clean: selection, checked, switch on, focus, the running Focus clock. Red is used
only for overdue, now, danger and errors.

- **Uncorrected entity colours in light (should fix).** These project and calendar glyphs use the
  raw swatch:
  - `features/search/components/SearchDialog.tsx:574`
  - `components/lists/MentionRow/MentionRow.tsx:30`
  - `GroupHeading`'s glyph via `features/tasks/components/views/group/TasksGroups.tsx:115`
  - `HomeSections`' `ProjectGlyph` (`features/home/components/HomeSections.tsx:197`, a `SwatchDot`,
    where the README says HomeRow draws the folder)

  `Sidebar` (`Sidebar.module.css:306-314`), `ProjectRow`, `ProjectCard` and `EntityPill` instead
  apply `brightness(0.72)` in light "so green and amber folders keep 3:1". Amber-500 on white is
  about 2.1:1. Fix: one shared rule, such as an `entity-glyph` class or `SwatchDot`/`Icon` prop in
  `components/entities`, or per-swatch `swatch-*-glyph` tokens in `tokens.json`. Use it everywhere
  an entity colour draws a glyph.

- **Swatch blue as the selection colour (should fix):** the editor's table selection (A.4).
- **Red can on trashed items (nit).** `shared/components/Trashed.module.css:18-21` draws a trashed
  item's can in `--danger`. It is a state, not a destructive action, and the plan keeps red for
  overdue, today, now and destructive. Use `muted-foreground`, or record it as decided.

#### B.5 Keys and focus

- **The "…" menus advertise a ⌘⌫ that does nothing (must fix, broken keyboard path).** The task
  page's menu shows `⌘⌫` on Move to trash (`features/tasks/components/detail/TaskDetailMenu.tsx:278`),
  and so does the note page's (`features/notes/components/detail/NoteDetailMenu.tsx:78`). But
  `mod+backspace` is bound only in the `list` and `board` scopes (`keyboard/default-keymap.ts:185,300`),
  and neither page registers a page-level trash command (only `page.duplicate`, ⌘D). Fix: register
  `page.trash` (global scope, `mod+backspace`) beside `page.duplicate` in both menus, or drop the
  shortcut from the item.
- **Focus halos under 3:1 (must fix):** see A.6, 17 places.
- **Nested interactive in project cards (must fix; axe's X4 rule, not in the Storybook run because `ProjectsFlat` is page code).** `features/projects/components/views/ProjectsFlat.tsx:72-93`
  gives the card `role="link"` with `tabIndex 0` and puts a `ProjectStatusPill` button inside it.
  ARIA link children are presentational, so axe reports `nested-interactive`, and plan 4.3 requires
  no new axe violations. `NotesViews.tsx:113` has the same role, but its card holds no button. Fix:
  make the title the link (a stretched-link pattern, as `NoteCard` renders `<a>`), with the pill a
  sibling; or drop the pill's interactivity in the card.
- **Hard-coded menu shortcuts (should fix).** These show literal key strings instead of
  `useCommandShortcut`, so the Vim keymap (README "Keys are the app's") isn't reflected:
  - `layouts/workspace/CreateMenu.tsx:56,59` ("c", "n")
  - `TaskMenus.tsx:46` and `NoteMenus.tsx:37` (`TRASH = '⌘⌫'`)
  - `TaskMenus.tsx:231` ("f")
  - `TaskDetailMenu.tsx:238` and `NoteDetailMenu.tsx:63` ("⌘D")
  - `CalendarHeader.tsx:197` ("T")
  - `WindowBar.tsx:150` ("⌘\\")
- **Tooltips missing keys (nit):**
  - The task row's status and priority buttons (`components/lists/TaskRow/TaskRow.tsx:408,436`)
    have no tooltip naming S or P.
  - The calendar's Today button and ‹ › stepper (`features/calendar/components/header/CalendarHeader.tsx:132-134`)
    don't show T and ←/→. The view menu does show D, W, M and T.
  - "New event" in the title bar's New menu shows no key (`CreateMenu.tsx:66-71`).
  - `IconButton` has no `shortcut` prop, so each site hand-builds the tooltip, as `WindowControls`
    does. Add `shortcut` to `IconButton`, mirroring `Tooltip`.
- **A permanently disabled button (nit).** `features/onboarding/page/Welcome.tsx:36-38` "What's a
  workspace?" is always disabled. Remove it until it does something.
- No `div`/`span` with `onClick` lacks a role or key handler. The one hit,
  `ProjectsFlat.tsx:87`, is a `display: contents` wrapper that stops propagation. All `outline: none`
  rules checked have a `:focus-visible` replacement, or are deliberate: popups, the in-place title
  inputs, and `CalendarCard`, documented at `CalendarCard.module.css:11-14`.

#### B.6 Copy

- **Title case on buttons and actions (should fix).** Decided (3.10) is sentence case:
  - `features/tasks/components/create/CreateTaskDialog.tsx:380`: "Create Task" / "Create Subtask"
  - `features/projects/components/create/CreateProjectDialog.tsx:165`: "Create Project"
  - `features/calendar/components/create/CreateEventDialog.tsx:306`: "Create Event"
  - `features/calendar/hooks/use-event-actions.tsx:148,174`: "Delete Event"
  - `shared/hooks/use-move-to-trash.tsx:78`: "Move to Trash"
  - `features/search/components/SearchDialog.tsx:370,382`: "New Task “…”", "New Note" (Decided
    3.10 names them "New task" and "New note")
  - `features/settings/hooks/use-transfers.tsx:143`: "View Tasks" / "View Notes"
  - `features/workspaces/components/ImportErrorDialog.tsx:48,58`: "Open It", "Choose Another Folder"
  - `shared/components/NotFoundPage.tsx:21`: "Go Home"
  - `layouts/workspace/WorkspaceOpenError.tsx:51,56,60,65`: "Go Back", "Choose a Workspace",
    "Show Log File", "Try Again"
  - `app/Root.tsx:87`: "Show Log File"

  Update the tests and e2e selectors that read these with them, and the README (`:426`).

- **Consistent, no action needed:**
  - "Delete forever" is used everywhere: the row, the bar, the page, and "Ask before deleting
    forever". "Delete permanently" does not appear.
  - Empty titles are "Untitled" everywhere.
  - There are no exclamation marks in UI strings, and no mentions of teams, sharing,
    collaboration or AI (the only "AI" is a sample project name in story fixtures).
  - Platform words go through `usePlatformWords`.
- The labels differ for one action: see B.1, "One action, five names".

### Fix first (4.4)

1. **Focus halos (A.6):** move the 17 halo-only `--ring` focus styles to `shadow-focus` or the row
   recipe. They fail 3:1.
2. **Page ⌘⌫:** register `page.trash` on the task and note pages, or drop the advertised shortcut.
3. **Calendar card:** hide Mark done on synced tasks.
4. **Project cards:** remove the nested interactive control.
5. **Dates:** give `DateItems` the real `DatePicker` (row menu, D, bars).
6. **Token cleanup:** retire `row-selected`, `--ring`, `shadow-md`, `shadow-2xl` and the dead
   tokens, and update the README's stale lines in the same change.
7. **Copy:** sentence case on the 15 button labels above.
