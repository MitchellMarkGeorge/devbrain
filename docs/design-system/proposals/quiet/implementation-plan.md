# Quiet: implementation plan

> **Shipped** (closed out 16 December 2026). This plan is kept as the record; see
> [the record's README](README.md). The **Proposals/Quiet** stories it cites were deleted in 4.6.

How the "Quiet" proposal moves from Storybook into the app. It's in three parts, done in order:

1. **The design system:** tokens, then the components, each with its stories and guide.
2. **The pages, one at a time,** with the changes that cross pages (the frame, selection, sheets,
   keys).
3. **A design review and audit** of the result.

Sources: the [audit](../../audit-2026-12.md) (its 17 findings are cited as **F1**–**F17**), the
[building blocks](building-blocks.md) and the [pages](pages.md), and the stories under
**Proposals/Quiet**. Those stories are the reference for every step: a step is done when the real
screen matches its proposal story, in both themes.

## Ground rules

- **A change lands whole** (CLAUDE.md, "Design system"): the component, its stories and its guide
  (`docs/design-system/components/<Name>.md`) in the same pull request, and `tokens.json` for a
  token (`npm run tokens`; never edit `tokens.css` or `tokens.ts`).
- **Website:** a change users can see goes through CLAUDE.md's "Keeping it in step with the app"
  list. In practice that means `npm run website:screenshots` and checking the home page's crops
  after phases 2 and 3.
- **Small pull requests, in order, into the feature branch** (see "How it lands"). Each step below
  is one pull request unless it says otherwise. It lists its scope, its files, and the check it
  must pass. Nothing ships behind a flag: the old look is replaced step by step, and each step
  leaves the app consistent with itself.
- **What doesn't change:** routing, data loading, IPC and the sheet model. Only the integration pages (3.9) touch routing, and follow `docs/renderer/routing.md`.
- **Keep the proposal until the end.** `screens/Proposals/` stays in place as the reference until
  phase 4 has signed off on everything, then it is deleted (4.6).
- **Checks on every pull request:** Prettier, ESLint, `tsc --noEmit -p tsconfig.web.json`, the unit
  and routing tests, and the screen stories (`Screens/*`) rebuilt to match, in both themes: Storybook opens
  in light, so dark needs the `theme` global set (`globals=theme:dark`).

## How it lands: a feature branch

DevBrain hasn't launched, so no one needs the old design kept running: the redesign replaces it
outright, with no switch or flag and no two looks side by side.

- **The branch:** `redesign/quiet`, cut from `main` when phase 0 starts. Every step's pull request
  targets it, not `main`, and is reviewed on its own as the plan describes.
- **Keeping up with `main`:** merge `main` into the branch at least weekly and before each phase
  starts (merge, don't rebase: the branch is shared by every step's pull request). `main` moves
  fast, and phase 1 touches every file that reads a colour, so small, frequent merges keep each
  conflict small. Feature work on `main` meanwhile uses the existing components and tokens; it's
  restyled when it reaches the branch, like everything else.
- **What can go to `main` directly:** phase 0's fixes and step 1.5's move of every icon import
  behind `icons.ts` (still mapped to Lucide) are right whatever the design, and landing them on
  `main` early shrinks every later merge. The switch of `icons.ts` to Hugeicons is on the branch.
- **The branch stays green:** the same checks as `main` on every pull request into it, so it can
  be run and dog-fooded at any point.
- **Stacked pull requests, one step each, so each is easy to review.** A session's series is a
  stack: its first pull request targets `redesign/quiet`, and each next one targets the branch
  below it (`<branch>-2` on `<branch>`, and so on), so every pull request shows only its own
  step's diff. Never point a whole series at `redesign/quiet` at once. Merge bottom to top; after
  each merge, retarget the next pull request to `redesign/quiet` (deleting the merged branch does
  it) before merging it, so nothing lands only in the branch below. Merge, never rebase.
- **Website screenshots wait for the end.** No pull request in phases 1–4 carries
  `website/src/assets/screenshots/*` or `website/public/og.png`: every series retook them and
  they conflicted on every merge. They're retaken once, in 4.6, before the branch merges into
  `main`. A pull request still carries its website code and docs changes (a drawn copy of an app
  glyph or palette, a user-doc line for a renamed feature); only the captures wait.
- **Landing it:** after phase 4's review (4.6), one pull request from `redesign/quiet` into `main`,
  merged as a merge commit so each step's history stays readable. Then delete the branch.

---

## Part 1: the design system

### Phase 0: fix what's wrong today (small, independent)

These are worth doing whatever else is decided, and they make the later diffs readable.

| #   | Change                                                                                                                                                                                                                                            | Files         | Done when                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------ |
| 0.1 | Move the three old screen frames (`screens/Calendar/AppFrame`, `screens/TaskDetail/frame`, `screens/Tasks/frame`) onto `screens/Shell/AppFrame`, so every screen story shows one app (**F14**)                                                    | `screens/*`   | No story imports the old frames; the old frames are deleted  |
| 0.2 | Seven theme colours that aren't Tailwind steps → the nearest step (**F2**; dark's sidebar → `black`, not its nearest step, which equals the page's `neutral-950`; so 0.2 follows 0.3); the text grey that fails AA → `neutral-500`/`400` (**F3**) | `tokens.json` | `npm run tokens`; contrast script (4.2) passes on every tier |
| 0.3 | Add the Tailwind steps the proposal uses that `tokens.css` lacks: `--black`, `--indigo-400`, `--indigo-600`, `--green-600`                                                                                                                        | `tokens.json` | Generated; nothing uses them yet                             |

### Phase 1: tokens

Move what `QuietBase.module.css` restates in `.quiet` into `tokens.json` as real tokens, light and
dark (**F15**). This is the largest single change; split it into three pull requests that each
leave the app rendering:

**1.1 Surfaces and text.**

- **Surfaces:** canvas `black` / `neutral-100`; panel `neutral-950` / `white`; overlay (glass),
  `neutral-900` at 88%; dialog `neutral-900` / `white`; backdrop.
- **Text tiers:** strong, body, muted (`neutral-200/300/400` dark, `neutral-900/800/600` light).
  Light's body is `neutral-800`, not the proposal's `neutral-700`: the user chose it so long text
  (notes, task descriptions) sits clearly above muted text (landed in 1.3).
  Light's muted is `neutral-600`, not `neutral-500`: found in phase 0, `neutral-500` measures
  4.26–4.38:1 on `neutral-100` (muted, secondary, accent, the sidebar's fill, the light canvas) and
  on a hovered row, under AA (F3 had measured it only on white, 4.74:1). Moving the canvas to
  `neutral-100` would make that failure more common, so the tier moves with it. Update the
  proposal's light muted to match when this lands, and check it still reads a step under body.
- `npm run contrast` (`scripts/check_contrast.mts`) must pass, with the allowlist entries this
  step fixes removed.
- Keep the old names as aliases of the new ones for this pull request only. 1.3 removes them.
  As landed: `popover` aliases the opaque `dialog`, not `overlay`, until 2.5 adds the blur; light
  `sidebar-accent` is black 5%, as `neutral-100` vanished on the new canvas; light
  `segment-foreground` takes `muted-foreground` (`foreground` at 60% fell under AA); light `edge`
  and `row-selected` are drawn from `neutral-950`, so lines and the hover tint don't lighten with
  body text.

**1.2 The control surface and the accent.**

- **Control surface:** `--control-fill`, `-fill-hover`, `-edge`, `-edge-hover`, `-shine`,
  `-drop`; `--hover`; `--field-fill`.
- **Accent:** `--accent` (`blue-500` dark / `blue-600` light; add `--blue-600`, which `tokens.css`
  lacks), `--accent-tint`, `--focus-ring` (the accent at full strength). `indigo-400`/`600`, added
  in 0.3 for the old choice, are left unused unless something else takes them.
- **Red and amber in light** (found by `npm run contrast`): `red-600` as text (destructive, an
  overdue date) is 4.29–4.38:1 on `neutral-100` and a hovered row; use `red-700` there. The
  in-progress status glyph, `amber-600`, is 2.88:1 on a hovered row, under the 3:1 a glyph needs;
  use `amber-700` in light. Remove their allowlist entries.
- **The rest:** primary (inverted neutral) and on-primary; on-accent; danger and danger-tint; checkbox edge
  and hover edge; switch off and thumb; the sidebar's current item and its edge; group-band mix.
- **Today and now:** `--now-indicator` (red-600) stays as it is, for today and the now-line.
- As landed: shadcn's `accent` (a hover grey) is renamed `item-hover` with the same value, so the
  name is the blue's; only red _text_ moved to `red-700` (red glyphs stay `red-600`, which passes
  3:1); and the step adds tokens only: the sidebar's chip, `ring` and the segmented control keep
  today's look until their phase 2 step.

**1.3 Type, size and radius.**

- **Type:** `--text-sm` 13/20; title sizes 24 (section), 28 (page, detail), 36 (Home greeting);
  Inter's display cut from 20px and tabular figures (**F13**).
- **Sizes:** `--row-height` 36 (40 as the comfortable option, **F6**); `--control-md` 28,
  `--control-sm` 24; `--sidebar-width` 240.
- **Radii:** the concentric set 6 / 8 / 12 / 16 plus capsule (**F5**).
- Drop the aliases from 1.1. Remove tokens that hold the same value for the same reason
  (**F15**'s list).
- As landed: the aliases from 1.1 and 1.2 go and their uses are renamed (the text tiers keep their
  names); `sidebar-ring`, `control-xs`, `control-2xs` and `radius-sm` merge into `ring`,
  `control-sm` and `radius-md`; `text-body` (14/20) keeps the editor's running text at 14px;
  `control-lg` steps down to 32 with the others; dark's in-progress and completed glyphs take the
  proposal's `amber-500` and `green-600`; light's body text becomes `neutral-800` (see 1.1).
  `card`/`muted` and `secondary`/`item-hover` stay separate: they match in dark but not in light, so
  **F15**'s merge doesn't hold for them.

**1.4 Motion.** Add `duration-instant` (80ms), `duration-medium` (200ms) and `ease-move` to
`tokens.json` beside the existing three durations and two curves, and to the reduced-motion block
([motion](motion.md), "Tokens"). Have `npm run tokens` also write the durations and curves into
`tokens.ts` (seconds and Bézier arrays) for Motion. Add `motion` as a dependency, with one
`MotionConfig reducedMotion="user"` and `LazyMotion` (`domMax`) at the root. As landed: the durations and curves are a `motion` family in
`tokens.json`; the root is `MotionProvider` (`components/lib/motion.tsx`, in the app's window and
Storybook's preview), with `LazyMotion strict`, so components draw `m.*`.

**1.5 Icons: Hugeicons** ([icons](icons.md); decided, Phosphor Regular the fallback). It was
tried across every Quiet story (`STORYBOOK_ICONS=hugeicons`) and chosen for its rounded corners and
joins, which match the capsules and soft surfaces, and for holding up at 16px in both themes. Add
`@hugeicons/core-free-icons` (and `@hugeicons/react`) as a dependency. Put every icon the app uses behind one module,
`components/ui/icons.ts`, that exports DevBrain's names (`Home`, `Tasks`, `Filter`…) mapped to
Hugeicons, so a component imports from it, never from an icon set, and a later change of set
touches one file. Move the ~220 files that import `lucide-react` to it (about 130 distinct icons;
the proposal's shim already maps 75 of them), `Icon` and `renderIcon` drawing at a 1.5 stroke.
Redraw `StatusIcon`, `PriorityIcon` and `ProgressRing` at 1.5 with Hugeicons' corner radius.

- **Map by meaning, then look.** Choose each icon from the set by what it means, then render every
  pair (old beside new, 16px, both themes) and check it by eye: the trial's first mapping had four
  wrong (Maximize came out as a hand, Filter and Display shared a glyph, Database wasn't a
  cylinder, Undo turned clockwise). Keep the review sheet with the pull request.
- **Where the free set is literal or short:** list in `icons.ts` any icon with no good match
  (the free set is one style, about 4,600 icons) and draw it in DevBrain's own component at the
  same stroke and radius, rather than mixing in another set.
- **No filled style:** the free set has none, so the current page keeps its chip, not a filled
  icon.
- **Move by area,** one pull request each (the shell, `ui/`, lists and entities, then each
  feature), so a wrong icon is easy to find in review; the alias keeps the rest building.
  Website: replace `@lucide/astro` with the same icons inlined, and update CLAUDE.md's note on
  keeping the two in step. ESLint: forbid `lucide-react` imports once the move is done. Delete the
  proposal's shim and the `STORYBOOK_ICONS` switch.

**Done when:** `QuietBase.module.css` reduces to the proposal-only bits (its `.quiet` wrapper
disappears in 4.6). `docs/design-system/README.md` lists the tokens by job, not by history
(**F16**: principles first, history moved to a changelog).

### Phase 2: components

Order by dependency: the frame first (the biggest visible change), then the control surface
everything shares, then what builds on it. For each component: the code, its stories (both themes,
every state the proposal shows), and its guide. Proposal references are in **bold**.

**2.1 The frame** (`shell/WorkspaceShell`, `shell/AppShell`, `shell/Page`, `shell/WindowBar`)

- The canvas, and the page as a lifted panel: 12px corners, the panel shadow, 8px inset; no
  bordered card on a ground of the same tone (**F4**).
- Sheets dock as a second panel in the same column. Its width animates; the page narrows, it
  doesn't jump.
- Title bar: the page's title in the search field; actions at the end as ghost icon buttons.
- Reference: every **Proposals/Quiet** story's window (`QuietFrame.tsx`).

**2.2 The sidebar** (`shell/Sidebar`, `shell/WorkspaceSwitcher`, `shell/SyncStatus`;
[sidebar](sidebar.md), the second pass)

- **Top:** the workspace at the top, full width (not cut off in the title bar), with **New** (N)
  beside it: a 28px icon button opening Task, Note, Event (the Home composer's kinds).
- **Navigation:** the pages, the current one on a fill (dark) or a white chip with a hairline
  (light); entity colours stay on glyphs (**F17**).
- **Items:** capsules like every control (the current page's chip, hover, the workspace and the
  footer's actions), 30px rows, a 16px icon in the label's colour (with Hugeicons' 1.5 line, a smaller or dimmer icon reads faint), groups parted by 20px of space.
  Pointing at a row is a step under the current page's chip in both themes.
- **A figure at an item's end** (`SidebarItem`'s new `meta`): quiet, 12px, tabular, never a
  badge, never in colour. Zero draws nothing.
- **Favorites and Recents:** Favorites before Recents, both collapsible; their chevron and "+"
  show on hover. An empty Recents says "What you open shows here."
- **The meeting card** (`SidebarUpNext`, new): above the footer, a raised card drawn like the
  page's cards (fill, faint edge, slight drop): the event's colour bar, its title, "in 8 min ·
  9:30", and Join (a default button). It rises in at 200ms and is the only card the slot ever holds.
- **Sync status:** shown only while it needs attention.
- **Settings:** settings has its own sidebar (Back to app, Current workspace, All workspaces),
  drawn the same way (`QuietSettingsSidebar`).
- Reference: **Proposals/Quiet/Tasks → Sidebar, second pass** and its states (`QuietSidebarNext`).
  The component stays without IPC: the figures and the card are props; 3.11 feeds them.

**2.3 The control surface:** one recipe (the fill, a hairline edge as a shadow, a 1px top shine)
for everything a click acts on that isn't a row.

- `ui/Button`: default / primary (inverted neutral, one per view) / ghost / danger; sm, md and lg
  as capsules; the shortcut after the label.
- `ui/IconButton`, `ui/ButtonGroup`, `ui/ToggleGroup` (segmented: capsule track, thumb).
- `entities/EntityPill`, `entities/SourcePill` (logo plus key), `detail/PillPopover`: pills on the
  control surface at 22–24px (**F1**).
- Reference: **Building blocks**, "Buttons" and "Pills".

**2.4 Fields and selection controls**

- **Fields:** `ui/Input`, `ui/Textarea`, `ui/Field`, `ui/Select` (a default button with a chevron,
  opening a menu).
- **Selection controls:** `ui/Checkbox` (subdued edge, checked in the accent, the mark `on-accent`), the radio,
  `ui/Switch` (28×16, accent when on).
- **Swatches:** `ui/SwatchPicker`.

**2.5 Overlays**

- `ui/DropdownMenu`, `ui/ContextMenu`, `ui/Popover`, `ui/Tooltip`: glass, 12px corners, 8px items
  (corners nest), keys at each item's end.
- Pickers: `entities/StatusMenu`, `PriorityMenu`, `ProjectPicker`, `ui/DatePicker`,
  `ui/DateRangePicker`. Search first; the current value checked; today as the red chip.
- `entities/EntityHoverCard` (task and event).
- `item-hover` (shadcn's `accent`, renamed in 1.2) moves to white 6% / black 5% here, with the
  overlays on glass.
- Reference: **Building blocks**, "Menus", "Pickers", "Hover cards", "Date range".

**2.6 Dialogs, sheets, toasts, the palette**

- `ui/Dialog`, `ui/ConfirmDialog`, `detail/CreateDialog`: opaque, 16px corners, a backdrop. They (and
  `ui/Command`) move from `radius-xl`, 12px since 1.3, to `radius-2xl`. A
  destructive action is tinted, never solid.
- `ui/Sheet`: the docked card, 44px header, properties as value buttons with a hover chevron
  (`detail/PropertyRow`).
- `ui/Toast`: a glass capsule stack.
- `ui/Command`: 600px, hanging 120px from the window's top, with scopes and keys.

**2.7 Lists**

- `lists/ListRow`: one 36px line at 13px, inset, rounded hover, no dividers (**F6**). The
  selection checkbox sits in a strip before the glyph: shown on hover, on focus, when selected,
  and on every row once any is selected. Selected neighbours join into one tinted block.
- `lists/TaskRow`:
  - Title, then pills for its source key, subtask count (the toggle) and parent; link and project
    at the end.
  - Priority always shown, on every row (changed after review: **F9** had it only when high).
  - Date coloured when it's today or overdue.
  - Subtasks under their parent with tree guides.
  - A compact form without the link pill (for Home).
- `lists/ProjectRow`: folder in its colour, name, Linear pill, status pill (dropped under a status
  group), progress ring plus percent, date.
- `lists/NoteRow`: one line, the preview after the title; link and project pills; edited time.
- `lists/GroupHeading`: an inset neutral band with the colour only on its glyph (**F11**; a tint of
  the group's colour was tried after review and dropped); its "+" is optional (none for date groups).
- `lists/ListToolbar`: views as plain words, the current one on the control surface; Filter and
  Display at the end; the filters that are set on a row of their own, as chips (**F7**).
- `lists/SelectionBar`: a floating glass capsule. One component; each list passes its own actions
  (tasks S/P/D/M; projects S/D/F; notes M/F/⌘⌫).
- `board/BoardColumn`, `board/BoardCard`: a column is a lane (a faint step off the panel) with a
  header, its cards and a "+ Add task" ghost row (no dashed slot), 272–340px wide; a card is the task row folded
  into a rectangle a step above the lane, with the checkbox at its top right and its priority always
  shown (changed after review); Completed can fold to
  a strip. The drag keeps today's mechanics (dnd-kit) with the new look: the card lifted and tilted,
  its place a faint copy, the target column tinted with a chip naming the sort.
- `notes/NoteCard`, `projects/ProjectCard`: rectangles with the field's fill and edge.

**2.8 Empty states:** `ui/EmptyState` uses `EmptyIllustration` for nothing-to-show and an icon
tile for failures; then a title, one line and one action. Reference: **Building blocks**, "Empty
states".

**2.9 Settings and integrations**

- `settings/SettingsGroup`: a group is a name, then a card of 56px rows split by inset hairlines.
- New components:
  - `ThemePicker`: three small window previews.
  - An `IntegrationRow` for the index.
  - An `AccountRow` for an integration's page.
  - A `Status` (a dot and a few words).
- `integrations/*` (`IntegrationCard`, `SourceRow`, `AccountStatus`) are replaced by these;
  delete them and their guides.

**2.10 Calendar pieces** (`calendar/*`)

- **Event blocks:** `EventBlock` uses the layout rules (shared lanes for the same start; a 40%
  indent for a cascade).
- **The week grid:** faint hour and day lines and weekend shade; the all-day row has column lines;
  today is a red chip and the now-line is red.
- **The cards and To schedule:** an event card and a task card (the hover cards' content with
  their actions), and `CalendarAgenda`'s rows restyled for the "To schedule" popover (see 3.4).
- **The month:** the mini month starts on Monday.

**2.11 Motion, with each component above.** Each component lands with its movement from
[motion](motion.md) ("What moves, and how"), not as a later pass:

- the press on `ui/Button`, the pills and chips;
- the sliding thumb on the views (`lists/ListToolbar`, a project's tabs) and `ui/ToggleGroup`;
- overlays from their anchor at the new timings, and the calendar's cards;
- the sheet column and the page narrowing in one transition (`shell/WorkspaceShell`), and a
  crossfade when a sheet shows another item;
- the selection bar rising; groups and subtasks folding by height; a completed task's beat before
  its row closes;
- the board's lift, carry and drop (dnd-kit's drag overlay and its drop animation, at these
  timings), and a column folding.

Each component's guide gets a short "Motion" line, and its stories a reduced-motion check.
Motion (the library) is used only where [motion](motion.md) ("Building it") says: the board's
layout animations, the views' and segmented control's shared thumb, the calendar's week step, the
selection bar's exit, and folds outside the virtualized lists. Everything Base UI opens stays on its
CSS hooks, and rows in virtualized lists leave by a `leaving` state, not `AnimatePresence`.

**Phase 2 is done when** every component's stories match its building-blocks counterpart in both
themes, and the screen stories (`Screens/*`) have been rebuilt from the new components.

---

## Part 2: page by page

Each page step swaps the page's own layout and styles to the proposal. It uses only Part 1's
components: no page-local versions of a pill, row or button. Each one ends with its screen stories
updated, `npm run website:screenshots` run if the page is captured, and its proposal story
compared side by side.

### Phase 3: pages

**3.1 Tasks** (`features/tasks`) _(the foundation; do it first)_

- **Header:**
  - The views (Open, Upcoming, Completed, All) on the left; Filter and Display on the right.
  - The filter chips row appears only while filters are set.
  - No page title: the title bar names the page (**F8**).
- **List:**
  - Rows and groups from 2.7; subtask trees with show/hide on the count pill.
  - The selection bar floats over the list.
- **Overlays:**
  - Row menu, pill pickers, create dialog, hover card and toasts from Part 1.
  - The S/P/D/M keys open the same pickers as the pills.
- **Empty states:** "No open tasks" (checklist) and "No tasks match these filters" (filter).
- **Board** (Display › Board): the columns and cards from 2.7, selection and the bar, dragging,
  Completed folded (whether it folds by default is a setting decision).
- **Carried over from 2.7:**
  - The header moves to `ToggleGroup variant="views"` and `ListFilterRow` (from `ListStatusChip` and the one-line
    `ListFilters`, which then go); "Upcoming" is a new scope, a page and data change.
  - The selection bar's actions show their keys once the keymap binds them (S/P/D/M).
  - The board: cards moving over together on a drop (Motion `layout` on the drawn cards, with the
    page's sort); the page passes each column's `count`, folds Completed (by default or not, as
    above) and gives the column its "…" `menu`.
- **Reference:** **Proposals/Quiet/Tasks** and **Proposals/Quiet/Board** (all stories).

**3.2 Task page and task sheet** (`features/tasks/page/TaskPage`, `sheets/TaskSheet`)

- **Layout:**
  - A centred content column (title 28px, description, subtasks, task note, mentions) and a rail
    of cards: Properties, then "Synced from Linear".
  - The rail measures the page, not the window: under about 1,000px it becomes a pill row under
    the title (a container query on the page).
- **Editing:** each value is a button with a hover chevron that opens the same picker as the row
  and the keys. Changes save at once; title and description are edited in place.
- **The sheet** draws the same properties block, so the page and the sheet read alike.
- **Reference:** **Proposals/Quiet/Task page**.

**3.3 Home** (`features/home`)

- **Layout:** centred; the logomark; a 36px greeting; the summary sentence; the time-of-day light
  at full strength.
- **Composer:** `HomeCapture` keeps its anatomy, redrawn:
  - Task / Note / Event as views (`ToggleGroup variant="views"`). Remove `CaptureBox.module.css`'s
    `.box .kind` overrides and the `capture-switch-*` tokens with it: since 2.3 the control draws
    its own sliding thumb, and those rules still fill the chosen item, so until then the composer
    shows a doubled thumb that jumps while the real one slides;
  - a 15px input;
  - property pills;
  - Add task as the page's one primary button;
  - glass over the light.
- **The one section** (meetings, today's tasks, recent notes, projects, get started) is built from
  Part 1's rows and cards. Join is a default button.
- **Footer:** centred; Reconnect shown only when it's needed.
- **Reference:** **Proposals/Quiet/Home**.

**3.4 Calendar** (`features/calendar`)

- **The week has the whole page.** `CalendarSidePanel` goes. Its month, agenda and "To schedule"
  move as below. Up next and the day's agenda are already on Home.
- **Header:**
  - The month as a button whose popover is the month (`ui/Calendar` in a `Popover`).
  - The stepper.
  - **To schedule n**, Filter, and a "Week ⌄" view menu (Day D, Week W, Month M, Go to today T) in
    place of the segmented control.
- **Grid:** from 2.10.
- **Cards for events and tasks:** clicking an event or a task's pill opens its card beside it (a
  `Popover` anchored to the block; the hover card's content plus actions):
  - an event's: Join and Open;
  - a task's: Mark done, Schedule and Open.

  The clicked item is ringed. Esc or a click elsewhere closes the card. Open, ↵ or a double-click
  shows the item's sheet with `sheet.show`, as today. A card is not a sheet: it has no URL param and
  no history entry.

- **To schedule:** a popover from the header listing every open task without a time, grouped
  Overdue, Today, This week, No date, with a search (the queries the panel reads today:
  `dueToScheduleQuery`, `inProgressToScheduleQuery`).
  - Each row is a drag source (`useCalendarDragSource`). The popover hides while a drag is under
    way and doesn't close on the drop. A click opens the task's card.
  - Cover the drag in the calendar's tests: drop a row on the week and check it gets a time.
- **Sheets are unchanged:** the `sheet` param, history, `useSheet` and `EntitySheet` stay as they
  are. The calendar only stops drawing a panel while one is open. No routing changes.
- **Reference:** **Proposals/Quiet/Calendar** (week, cards, To schedule, month, event open).

**3.5 Projects** (`features/projects`)

- **List:**
  - Views from the status filter (Active, Not started, On hold, Completed, All), Filter and
    Display.
  - All groups by status; rows and cards from 2.7, with selection and the bar.
- **Project page:**
  - Laid out as the task page: the description is the whole column (no task list).
  - The rail holds Properties, Progress (percent, status bar, counts, overdue), Notes, and Synced
    from Linear.
  - The tabs (Overview, Tasks n, Notes n) are the views at the top of the page, with the tab's
    actions at the row's end.
  - Narrow window: the properties become pills.
  - Tasks tab: the Tasks list without the project. Notes tab: note rows without the project.
- **Reference:** **Proposals/Quiet/Projects**.

**3.6 Notes** (`features/notes`)

- **List:**
  - Grouped by last edited (Today, Yesterday, This week, Earlier; no "+").
  - New note at the header's start; one-line rows; selection and the bar; cards view.
- **Note page:**
  - The document alone in a 680px column: the project pill above the title, then the edited time
    and word count, then link pills (its task, its tasks with a ring, mentions, + Link). Each pill
    opens a popover.
  - The editor's text is unchanged.
- **Reference:** **Proposals/Quiet/Notes**.

**3.7 Settings** (`features/settings`, `routes/app/$workspaceId/settings/*`)

- **Page:** each section is a 640px column (24px title and a lead), then groups of cards of rows.
- **Preferences:** the theme picker; the time format as segmented; the start page as a select;
  switches.
- **General:** name field, swatches, folder, and Delete as the danger row.
- **Tasks, Calendar, Data & storage, Import & export:** the same row patterns.
- **Reference:** **Proposals/Quiet/Settings**.

**3.8 Integrations: index** (`routes/.../settings/integrations.tsx`)

- **One row per integration,** grouped by kind (Calendars, Issues & tasks, Code, Messages):
  - Connected: whose it is, and its status (Synced / Signed out / Off), with Reconnect only when
    needed.
  - Not connected: what it brings in, and Connect.
  - Coming later: says so and opens nothing.
- **Narrowing:** All / Connected views and search. Both filter on the client; there are few rows.
- **Where it lives:** the provider's kind and blurb are static data in `src/common` beside the
  provider labels.

**3.9 Integrations: a page per integration** (new route `settings/integrations/$provider`)

- **Header:** back to the index, the tile, the name and the tagline.
- **Notice:** shown when an account needs you, with Reconnect.
- **Accounts:** `AccountRow` each, with a "…" menu (Sync now, Update key…, Turn off,
  Disconnect…), then Add another account.
- **What it brings in:** the provider's own groups (Google's calendars with their switches and
  "show tasks on the calendar"; Linear's tasks).
- **Routing:** follow CLAUDE.md "Routing": a file route under the workspace, a thin route file,
  and a loader that primes the integration's queries. Add the route to the routing tests.
- **Website:** check the user docs that describe connecting Linear and Google Calendar, and update
  their screenshots.
- **Delete the old components:** once 3.8 and 3.9 no longer use them, delete
  `integrations/IntegrationCard` (with `IntegrationCardAlert` and `IntegrationSwitchLabel`),
  `SourceRow` and `AccountStatus`, and their guides. 2.9 left them in place because the feature
  still imported them.

**3.10 Focus, Search, Trash, Onboarding** (Focus's route, `features/search`, `trash`, `onboarding`)

- No proposal stories yet. Before each, add one under **Proposals/Quiet** (one review round), then
  apply it as above.
- **Trash:** the list pattern (rows, selection, the bar with Restore and Delete forever).
- **Search:** the palette's results pattern at page size.
- **Focus:** Home's section rows.
- **Onboarding:** the dialog and setup-row patterns.

**3.11 The app sidebar's figures and card** (`layouts/workspace/AppSidebar`) _(after 3.4 and 3.10)_

- **Focus:** how many tasks are in focus, from the query the Focus page reads. (There are no
  Focus sessions, so no running clock.)
- **Calendar:** the next meeting's start today (the user's time format); nothing once the day's
  meetings are over. Tasks carries no figure: it would only repeat the page's own count.
- **The meeting card:** from 15 minutes before an event with a conference link until it starts.
  Join opens the link; clicking the card opens the event's sheet. Events without a link don't
  show one.
- **New:** the same create commands as ⌘N and Home's composer.
- **The sync line's `lastSyncedAt`:** since 2.2 the sidebar draws nothing for a sync that went well,
  so nothing reads `SyncSummary.lastSyncedAt` (`shared/lib/sync-state.ts`). Decide here whether
  anything should; if not, drop it.
- Cover in a new `tests/layouts/workspace` (mirroring the folder): the figures follow their queries (a task added to focus updates
  Focus), the card appears and goes at its times (fake timers), and nothing shows on a quiet day.

### Phase 3, across pages (the overall experience)

Land these with the first page that needs them, then check them on every page that follows:

- **One way to act on a thing.** A pill, its row's menu, its key and the selection bar open the
  same picker. Audit every entry point per property (status, priority, dates, project, link) once
  Tasks, Projects and Notes are done.
- **Selection on every list:** tasks, projects, notes, trash, a project's tabs and Home's task rows.
  The same checkbox strip and the same bar; Esc clears; ⌘A selects all.
- **The page never jumps.** Sheets dock beside the page, the calendar keeps the sheet column, the
  rail turns to pills by container width, and skeletons hold the final layout.
- **One primary per view,** checked page by page: Home's Add task, a dialog's confirm, an
  integration's Reconnect.
- **Colour means state; the accent means "this one".** Entity colours stay on glyphs; red is for
  overdue, today and the now-line; amber for needs-you; blue for selection, focus and on.
- **Keys and focus:** every new control is reachable by Tab and shows the focus ring. Menus open
  from the keyboard; the view menu and the pills keep their single-key shortcuts.
- **Motion:** sheets and pickers use the existing durations; respect reduced motion (the Home
  light already stops).
- **Copy:** the app's voice (CLAUDE.md, "Voice") in every new string: empty states, notices,
  integration lines.

---

## Part 3: design review and audit

### Phase 4: review the result (after each page, and once at the end)

**4.1 Side by side.** Each page's real screen against its proposal story at 1440×1024 and 960×640,
dark and light: layout, spacing, type, colours, every state the proposal has (empty, selected,
open picker, signed out). Differences are fixed, or recorded in `pages.md` as decided.

**4.2 Contrast.** Re-run the contrast script over the final tokens. Phase 0 wrote one (for
#359) that reads the generated `tokens.css`, resolves `var()` and `color-mix()`, and checks every
text token on every surface in both themes, but it isn't in the repo yet: add it to `scripts/`
before phase 1, and run it after every token change:

- Every text tier on canvas, panel, overlay and dialog passes AA (4.5:1 body; 3:1 for large text
  and control boundaries).
- The accent, red, amber and green as text pass on their surfaces.
- Checkbox and switch boundaries are at least 3:1 on hover and focus.

**4.3 Accessibility.**

- Run axe over every screen story with no new violations. Add `@storybook/addon-a11y` in phase 2 so
  each component's stories are checked as they land.
- Manual keyboard pass per page: Tab order, visible focus, Esc closes, pickers and menus work
  from the keyboard.
- VoiceOver pass on a row, a pill, the selection bar, a dialog and the integration index.
- Reduced motion, and 200% zoom at 960 wide.
- Motion: each movement against its specimen in **Proposals/Quiet/Motion** (timing, curve,
  origin); nothing jumps a frame (layout moves with what takes room); every transition can be
  interrupted midway; with reduced motion, only fades remain and every end state is the same.

**4.4 Consistency audit.** Grep for what the system replaced and should be gone:

- `border-bottom` dividers in lists;
- in dark, anything lifted (a card, a control, a panel) held up by a white edge over 6% rather than
  its fill and a shadow;
- page-local pill and button styles;
- hard-coded colours outside `tokens.json`;
- non-concentric radii;
- old token aliases;
- any component without its guide.

Then walk the "across pages" list above on every page.

**4.5 Re-audit.** Write `docs/design-system/audit-<date>.md` against the same 17 findings. For each:
fixed, changed, or still open, with a screenshot. Add the new surfaces (settings, integrations, the
calendar's sheet column), and anything found while building that the proposal didn't foresee.

**4.6 Close out.**

- Merge `main` into `redesign/quiet` a last time, rerun every check and the website's screenshots,
  then merge the branch into `main` (a merge commit) and delete it.
- Delete `screens/Proposals/Quiet*` and `QuietBase.module.css`; keep `docs/.../proposals/quiet/`
  as the record, with a note that it shipped.
- Update the Figma file (`w9WtYAUXkkzqKIMAzFo08I`) from the code, and resync the Claude
  design-system page (CLAUDE.md, "Design system").
- Final `npm run website:screenshots` (the only time in the redesign the captures are retaken;
  check the home page's crops), and the website's `npm run check` and `npm run build`.

---

## Order and size at a glance

| Phase | Steps                                      | Size   | Visible to users                  |
| ----- | ------------------------------------------ | ------ | --------------------------------- |
| 0     | Old frames, off-palette colours, AA grey   | Small  | Barely                            |
| 1     | Tokens (three pull requests)               | Large  | Colours and type shift everywhere |
| 2     | Components 2.1–2.11                        | Large  | The frame first, then everything  |
| 3     | Pages 3.1–3.11, then the cross-page checks | Large  | Page by page                      |
| 4     | Review, audit, close out                   | Medium | Fixes only                        |

**Risks**

- **The branch drifts from `main` (all phases):** the longer it lives, the larger each merge. Merge
  `main` in weekly, land phase 0 and the icon import move on `main` early, and keep phases 2 and 3
  back to back.
- **Tokens (1):** touches every file that reads a colour. The aliases in 1.1 keep it safe; screen
  stories catch regressions.
- **The calendar's popovers (3.4):** dragging from a popover onto the grid needs the popover to
  step aside during the drag without closing; prototype it early.
- **The new integration route (3.9):** new loaders and tests.
- **Icons (1.5):** about 220 files change; a wrong match is easy to miss in a diff. The per-area
  pull requests and the side-by-side review sheet are the guard.
- **The sidebar's live figures (3.11):** a minute clock and a timed card in a component on every
  page; keep the tick inside the figure so the rest of the sidebar never re-renders.
- **36px rows (2.7):** a denser list everywhere. `--row-height` keeps 40px as the comfortable
  value, so a density setting can be added later without touching the rows.

**Decisions still open** (from the review rounds; settle before the step that needs them)

- **The app icon's ground:** `scripts/icons/render.mjs` draws it on `#111111`, a brand asset left
  as it is in phase 0; whether it follows `neutral-950` (before 4.6).
- **Home's meeting rows:** whether they should select (before 3.3).
- **Focus's figure:** a plain count of what's left, or "2 of 5" once some are done today (before
  3.11; proposed: the plain count).
- **A collapsed icon rail** for narrow windows: a shell change, not in this plan.
- **The calendar's overlap layout:** events that start together sharing the width, and a 40%
  cascade for one that starts inside another, needs overriding FullCalendar's placement (its
  `slotEventOverlap` cascades every overlap at its own levels' indent). 2.10 kept FullCalendar's
  layout; revisit after phase 3.
- **The integrations directory:** whether a "Browse integrations" tile page is wanted once there
  are many (after 3.8).
