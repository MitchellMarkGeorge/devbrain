# DevBrain design system

The design system for the DevBrain app: shadcn's components on Base UI, drawn in DevBrain's own
"Quiet" direction ([the audit](audit-2026-12.md), [the plan](proposals/quiet/implementation-plan.md)).
Every component is on it, and the [re-audit](audit-2026-12-16.md) says where each finding
stands. Earlier systems are in `archive/`; the history is in [the changelog](CHANGELOG.md).

## Principles

Each one checkable on a screen:

1. **Content leads, chrome recedes.** The page is a lifted panel; the sidebar, the canvas and the
   controls sit a tier below it. Nothing names a page twice: a list starts with its views.
2. **Lift, don't line.** Surfaces separate by tone and shadow, rows by space. A line is the last
   resort.
3. **What you can click looks one way.** Pills, buttons, the current view and filter chips share
   the control surface; plain text is never clickable.
4. **Corners nest.** Each radius is the one around it less the space between; the control surface
   is a capsule.
5. **Colour means state; the accent means "this one".** Status, due and priority keep their hues;
   entity colour lives inside its pill; one accent marks what is current or chosen. Every colour is
   a Tailwind step.
6. **Dark mirrors light.** The same steps between surfaces, the same quiet edges, at the other end
   of the scale; nothing is brighter in dark than it needs to be to pass AA. Its text and state colours sit a step
   under full brightness, so dark is as quiet as light. What's lifted is a step brighter and
   casts a shadow; its edge only keeps the shape.
7. **Every token has one job.** If two tokens hold the same value for the same reason, one goes.

## Source of truth

**The code is the single source of truth**: this README and the guides in `components/`, the
tokens in `tokens.json`, and the components in `src/renderer/components/` with their Storybook
stories (`npm run storybook`), which are the browsable version. A change to the design lands in
the component, its stories and its guide together. The Figma file and the
[Claude design-system page](https://claude.ai/artifact/9ZGwb8KzWqLyDsnPnoTLav) follow the code;
both are behind it today (the Claude page predates the Figma audit of Nov 2026). See `CLAUDE.md`.

## Files

- `tokens.json`: every token, and the only file here the app uses. `npm run tokens` generates
  `src/renderer/styles/tokens.css` from it. After changing a colour, run `npm run contrast`
  (`scripts/check_contrast.mts`): it checks the generated colours in both themes, text at 4.5:1
  on every surface it is drawn on, and focus, control state and status glyphs at 3:1. It fails
  on any pair under its ratio.
- `components/`: the guide for each component in `src/renderer/components/` (`ui/`, `entities/`
  and the feature groups), describing what it does. The layout utilities (`Text`, `Heading`, `Flex`, `Grid`, `Box`, `VisuallyHidden`, `Inert`) have
  none: they only apply the type, space and colour rules below.
- `reference/`: superseded and out of date. The stylesheet and React stand-ins behind the Claude
  design-system page, kept until that page is synced from the code; nothing imports them, and
  nothing should be built from them.
- `CHANGELOG.md`: how the system got here: what came from shadcn's Nova, what DevBrain kept, and
  what changed when.
- `archive/`: superseded systems. The implementation notes in the
  [v1 spec](archive/devbrain-v1/README.md) (Base UI parts, styling without Tailwind) still apply,
  except that variants are now `cva` classes rather than `data-variant`/`data-size` styles.

## Foundations: the tokens by job

Every token is in `tokens.json` (dark, then light where it differs); `npm run tokens` writes them
to `tokens.css`. Every colour is a Tailwind step, or white, black or a token at an opacity, written
as a recipe (`{foreground} / 4%`) so a derived colour says what it derives from. `npm run contrast`
checks each text tier on each surface (4.5:1) and each glyph and control edge (3:1), in both
themes.

**Colours are OKLCH, and mix in oklab.** The palette is Tailwind v4's, stored as Tailwind defines
it (`oklch(63.7% 0.237 25.331)` for `red-500`), not as hex: a few steps (the saturated reds,
blues, violets, greens and ambers) lie outside sRGB, and a wide-gamut (P3) screen shows them in full
where hex would clip them. Black and white stay `#000000` and `#ffffff`. Every `color-mix()`, in
`tokens.css` and in the components' and the website's CSS, is `in oklab`, as Tailwind's are: a
tint or a hover mixed in oklab keeps its hue and changes evenly in lightness. A token at an
opacity (`{foreground} / 4%`) is written `color-mix(in oklab, var(--foreground) 4%, transparent)`,
which only scales its alpha. Hex is written only where a native API takes nothing else: the
window's colours main hands Electron (`WINDOW_BACKGROUND`, `WINDOW_FOREGROUND`,
`TITLE_BAR_BACKGROUND`) and the OAuth pages' colours, generated into `src/common/theme.ts` as each
colour clipped to sRGB, which is the hex Tailwind publishes for each step. `npm run contrast`
measures the clipped colour too: what an sRGB screen shows, and the conservative case on a P3 one.
A colour the user picks (a project's, a calendar's) is still stored as `#rrggbb`.

### Surfaces

| Token      | Job                                                           | Dark                 | Light          |
| ---------- | ------------------------------------------------------------- | -------------------- | -------------- |
| `canvas`   | The window: under the sidebar and the title bar               | `black`              | `neutral-100`  |
| `panel`    | The page, a step lighter than the canvas                      | `neutral-950`        | `white`        |
| `card`     | Cards and board cards                                         | `neutral-900`        | `neutral-50`   |
| `muted`    | Bands and quiet fills on the page: the all-day row, code      | `neutral-900`        | `neutral-100`  |
| `overlay`  | The one glass: menus, popovers, tooltips, hover cards, toasts | `neutral-900` at 88% | `white` at 78% |
| `dialog`   | Dialogs and the command palette (opaque: too large for glass) | `neutral-900`        | `white`        |
| `backdrop` | Behind dialogs, the palette and the drawer                    | black 55%            | black 25%      |

Settings groups (`SettingsGroup`) are not on `card`: they sit on `field-fill` with the
`control-edge` ring, as fields do, so a group reads as the rows it holds rather than a raised card.

Shadows go with them: `shadow-panel` lifts the page (and a docked sheet, a page beside the page)
off the canvas, `shadow-overlay` and `shadow-dialog` float what's above it, and
`shadow-board-card` seats a card. (`shadow-md` and `shadow-2xl` remain for the website only.)

### Text

| Token                    | Job                                                                                                                                         | Dark          | Light         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------- |
| `foreground-strong`      | Titles and the names in rows                                                                                                                | `neutral-300` | `neutral-900` |
| `foreground`             | Body: descriptions, labels, a note's text                                                                                                   | `neutral-300` | `neutral-800` |
| `muted-foreground`       | Secondary: metadata, menu icons, the sidebar                                                                                                | `neutral-500` | `neutral-600` |
| `placeholder-foreground` | Placeholders only, never labels: an empty field's hint, "Untitled", "Start writing…" (a step quieter, 3:1 at least: a deliberate exception) | `neutral-500` | `neutral-500` |
| `on-primary`             | On `primary`                                                                                                                                | `neutral-950` | `white`       |

Three tiers, each passing AA on every surface (but for dark's muted text, below); below the muted tier, hierarchy comes from size and
weight. Light's muted tier is `neutral-600` (`neutral-500` is 4.3:1 on the `neutral-100` canvas),
and its body is `neutral-800`, so long text (notes, task descriptions) sits clearly above it.
In dark, titles and body are one colour, `neutral-300` (13.4:1 on the panel), and a title leads by
its weight; muted text is `neutral-500` (4.2:1), well under them, as Linear's secondary text is.
Light's are 17.9:1, 15.1:1 and 7.8:1. Light text on a dark ground reads stronger than its ratio,
so dark's is kept lower.

Dark's muted text is a **deliberate exception** to the three tiers passing AA: at `neutral-500` it
is 4.2:1 on the panel, 3.8:1 on a card or dialog and 3.1:1 on a pointed-at card in a popover, the
lowest, so the secondary text recedes as Linear's does. `npm run contrast` holds it to 3:1 on
every surface. It is the placeholder's grey in dark: there an empty field is told from a filled
one by its wording, not its colour.

A placeholder is not a tier of written text: it stands for what isn't there yet, so it sits a step
under the muted tier (`neutral-500` in both themes: 4.2:1 on the dark panel, 3.8:1 on a dark card
or dialog, 4.7:1 on white), checked at 3:1 by `npm run contrast`.

That is a **deliberate exception** to WCAG 1.4.3, which counts placeholder text as text (4.5:1),
decided in phase 4's review (C4): at 4.5:1 an empty field would read as filled, and dark's
placeholder would sit almost on the muted tier. It covers placeholder text only: the hint in an
empty field, an empty title, the editor's empty line. Anything the user reads to know what a value
is (a property's label, a section's name, a group label) is text, and takes `muted-foreground` or
stronger, never the placeholder grey.

### Lines

`border` between settings rows and around pills; `control-edge` around fields (inset, on
`field-fill`); `edge` around anything raised; `border-strong` inside popovers; `grid-line` (`foreground` at 5% in dark, 10% in light, where 5% vanished on white) for the calendar's hour
and day lines, fainter so the events lead, with `grid-weekend` (2%) shading its weekends. Translucent in dark, so they show on the page, on a card
and on a hovered row alike. Lines are the last resort (principle 2).

### Fills and states

- **Hover:** `hover` on a pointed-at row or item on the panel or canvas (white 4% / black 4%);
  `item-hover` (white 6% / black 5%) on a highlighted menu item, picker choice or command result,
  on glass. One hover per surface: every row on the panel (task, list, home, property and the
  compact rows) hovers with `hover`; a list inside a popover hovers with `item-hover`
  (`PillPopover` sets `--row-hover`). A selected row takes `accent-tint` (neighbours join into one
  block).
- **Loading:** `skeleton` (white 6% / black 8%) fills a placeholder's bars, a step firmer than a
  hover in light so they show on the white panel.
- **The accent** (`accent`: `blue-500` / `blue-600`) marks what is chosen or current, never
  decoration: the selection (`accent-tint` under it), a switch that's on, a link in a note's text
  ("this goes somewhere", told from underlined text by its colour), and focus (`focus-ring`,
  the accent at full strength outside a 2px gap of the surface's colour: `shadow-focus`; a row's
  focus is an inset 1px `focus-ring` on its hover fill). `ring`, the old neutral outline, is left
  for the website only.
- **The control surface,** one recipe for everything a click acts on that isn't a row (buttons,
  pills, the current view, filter chips, the title bar's search): `control-fill` a step above what
  it sits on, a `control-edge` hairline drawn as an inset ring, `shadow-control` to seat it; each
  steps up on hover (`control-fill-hover`, `control-edge-hover`) and a step further while pressed
  (`control-fill-pressed`). `control-shine` is none. Moving between the medium variant and the
  flat fallback is a change to these values alone. Every control on it is a capsule.
- **Fields:** `field-fill` with the control's edge.
- **The primary,** one per view: the text colour filled (`primary`, `primary-hover`, with
  `on-primary` on it, and `shadow-primary`'s quiet depth). The accent stays for what is chosen, so
  the primary needs no colour.
- **Danger:** `danger` text with `danger-tint` under it on hover, never a solid red.
- **Selection controls:** a checkbox or radio rests on `check-edge` (about 2.5:1) and comes up to
  `check-edge-hover` (over 3:1) on hover and focus; checked is the accent, with its mark in
  `on-accent`. A switch is
  `switch-off` with a `switch-thumb` and no edge, under 3:1 off (a deliberate exception, recorded
  in the Switch guide); on, it is the accent.
- **The sidebar's current page** is a chip: `nav-current` with `shadow-nav-current`.
  `sidebar-accent` is its hover.
- **A group heading's band** is `group-band`, the group's colour only on its glyph.
- **The board:** a column is a lane, `board-lane`; a card is a step above it, `board-card` (and
  `-hover`) with a hairline `board-card-edge` (and `-hover`) and `shadow-board-card`. A card in
  the hand takes `shadow-overlay`. The calendar's selected item (its card open) is lifted by
  `shadow-lift`, a step above it, in place of a ring.

### State colours

- One meaning each, each with its own icon shape: `status-*`, `priority-*`, `health-*`,
  `date-today`, `date-overdue`, `warning`. Light uses deeper steps so they read on white and on a
  hovered row (amber text, `date-today` and `warning`, is `amber-800`, so it holds 4.5:1 on a
  selected row's `accent-tint` too; amber glyphs stay `amber-700`); in dark, green and lime take their 600 steps (`green-600`,
  `lime-600`), so they mark rather than glow. The amber glyph (`health-at-risk`) is `amber-700` in
  both themes, one colour wherever it shows. In progress (`status-in-progress`) is yellow,
  `yellow-500` in both themes: about 1.9:1 on white, a **deliberate exception** to the 3:1 a glyph
  needs (a yellow that holds it is a brown; the glyph's shape says in progress), held to 1.5:1 by
  `npm run contrast`. Amber text can't
  be: it is `amber-600` in dark, where light's `amber-800` is 2.5:1 on a hovered row, and light
  needs `amber-800` on a selected row, where `amber-700` is 4.0:1.
- **One red.** In dark everything red is `red-400`, but an overdue date, which a list repeats down
  its rows: `red-400` at 80%, the rest `neutral-500`. In light, red text (`danger`, `date-overdue`) is
  `red-700` and red glyphs (`status-overdue`, `priority-high`, `health-off-track`) `red-600`, which
  passes a glyph's 3:1 but not text's 4.5:1 on the `neutral-100` canvas. Today's date chip and the
  time grid's now line are `now-indicator` (`red-600`), carrying a white number.
- **Due dates take their tone wherever they show.** An open task's (or project's) due date before
  today is drawn in `date-overdue`, today's in `date-today`, text and glyph alike: in rows and
  cards, pills (`EntityPill tone`, which `DateRange` and the hover cards pass), a synced task's
  read-only row (`ReadOnlyRow tone`), "To schedule" (`CalendarAgendaItem detailKind`) and the
  calendar's task card. Take the tone from `dueTone` (a task) or `dateTone` (anything else with a
  due date); a closed one has none, and later dates stay in the secondary grey. A date keeps its
  case ("Due Oct 26"); only a relative day goes lower case mid-sentence ("Due today").
- **Swatches:** users pick from six (`swatch-*`), shown as 3px bars, dots and swatches; workspace
  tiles sit on their 900 step (`swatch-*-tile`); `swatch-*-tint` behind a coloured callout.
  A glyph drawn in a user's colour (a project's folder wherever it shows, a callout's icon) takes
  it through `glyphColor`: `color-mix(in oklab, <colour> var(--entity-glyph-amount), black)`, the
  colour as it is in dark and 72% of it in light, so green and amber keep the 3:1 a glyph needs on
  white. Never a `filter` of a component's own.
- `syntax-*` colours code; `platform-*` are other brands' marks.

### Type

- Inter for everything, as the variable font with its optical-size axis (`@fontsource-variable/inter`),
  so titles from about 20px take Inter's Display cut on their own (`font-optical-sizing: auto`);
  Geist Mono for code. Bundled (`src/renderer/styles/fonts.css`), so nothing is fetched.
- **Sizes by job:** `text-sm` (13/20) for UI text (rows, menus, controls, the sidebar);
  `text-body` (14/20) for running text in the editor; `text-xs` (12/16) for metadata, badges,
  shortcuts and menu labels; `text-title-page` (28/36) for a page or a detail, `text-title-greeting` (36/44) for Home's greeting. The Tailwind scale (`text-base` to
  `text-3xl`) stays for what hasn't moved yet.
- **Weights:** 400 running text and rows, 500 controls, labels and small titles, 600 titles.
- Figures that line up (dates, times, counts, keys) are `tabular-nums`.

- **The calendar's numbers are proportional:** its grid, blocks, cards, agenda rows and the month
  (`ui/Calendar`, in every date picker) draw their digits as the font does, without
  `tabular-nums`, which read oddly there (the user's call after 3.4).

### Space, size and shape

- **Space:** a 4px scale (`space-*`).
- **Controls:** `control-md` (28px) the default (buttons, inputs, selects, segmented controls, menu
  items), `control-sm` (24px) small buttons, pills and segments, `control-lg` (32px) large
  buttons; `pill-sm` (22px) a pill in a list row or a card; `check-size` (16px) a checkbox, a
  radio and a switch's height; `swatch-size` (18px) a colour swatch. Icons are `icon-sm` (12px) in pills
  and small buttons, `icon-button` (14px) in other buttons, `icon-md` (16px) in rows and menus. The selection bar's actions are `selection-bar-action` (30px).
- **Lists:** `row-height` (36px),
  `group-height` (32px) bands, `group-gap` (8px) above them; on the board `board-card-gap` (6px)
  between cards and around them, lanes from `board-column-min-width` (272px) to
  `board-column-max-width` (340px), `board-column-folded` (44px) for a folded one.
- **Frame:** `title-bar-height` (44px), `sidebar-width` (240px), `sheet-width`, `menu-width`,
  `picker-width` (260px), `hover-card-width` (340px), `pill-popover-width` (380px), `dialog-width`, `toast-width`, `content-max-width` (720px) and `home-max-width` (720px), and the
  window's minimum and breakpoints (`window-min-*`, `breakpoint-*`).
- **Corners nest:** `radius-check` (4px) a checkbox, `radius-md` (6px) inside a control, `radius-lg` (8px) rows, fields and items,
  `radius-xl` (12px) the panel, cards, menus and the sheet, `radius-2xl` (16px) dialogs,
  `radius-full` the control surface; `radius-xs` (2px) for thin bars.
- **Shadows** as above, plus `shadow-segment` under a segmented control's thumb (the control's
  edge and drop) and `shadow-focus` for the focus ring.

### Motion

- **Durations by job:** `duration-instant` (80ms) a press; `duration-fast` (100ms) hover, overlays
  leaving, crossfades; `duration-normal` (150ms) overlays arriving, dialogs leaving, switches;
  `duration-medium` (200ms) dialogs arriving, and things that change size in place (thumbs, folds and their chevrons, drops, bars);
  `duration-slow` (250ms) sheets, toasts and the sidebar.
- **Curves:** `ease-out` for arrivals of small things (overlays, the selection bar, a card lifted);
  `ease-surface` for large surfaces, so their motion reads; `ease-move` for a thing moving between
  two places or changing size. Exits run at about two thirds of the entry. Nothing bounces.
- **CSS first.** Hover, press, focus and everything Base UI opens and closes move in CSS, on these
  tokens. [Motion](https://motion.dev) (`motion/react`) is for the few movements CSS does badly
  (layout moves, a shared thumb, exits after React has removed a thing, folds outside the
  virtualized lists), with its durations and curves from `DURATION` and `EASE` in
  `src/renderer/styles/tokens.ts`. The root mounts `MotionProvider`
  (`src/renderer/components/lib/motion.tsx`: `MotionConfig reducedMotion="user"` and `LazyMotion`
  with `domMax`), so components draw `m.*` elements. See the
  [motion proposal](proposals/quiet/motion.md) for what moves, and how.
- **Today:** menus, pickers, popovers, tooltips and hover cards grow from their anchor, from
  `overlay-scale` (96%) and `overlay-shift` (4px toward it) as they fade, in `duration-normal` on
  `ease-out`, and leave in `duration-fast`. Dialogs (and the ⌘K search) fade in as they rise `dialog-shift` (8px) from `dialog-scale` (97%)
  over a fading backdrop, in `duration-medium` on `ease-surface`, and leave in `duration-normal`.
  Sheets slide in from the right (docked, the page narrowing with them as the sheet slides its last
  `sheet-shift`, 16px; or floating over a fading backdrop); the sidebar slides out to the left as it
  hides and back in as it docks, and its drawer slides in from the window's left edge; toasts rise
  in from below the window's edge, the stack shifting back on the same curve. A sheet's bar for
  unsaved changes opens up from its foot in `duration-medium`, and leaves in `duration-fast`. The app shell fades
  in as it appears (after the splash), growing from 99%.
- **The focus ring appears at once,** and fades as focus leaves. A control draws its ring in its `box-shadow`, which it also transitions for its hover's edge, so it gives that transition `--ring-speed` (`box-shadow var(--ring-speed)`), never a duration of its own: `--ring-speed` is `duration-fast` everywhere but on the element keyboard focus is on, where it is 0ms (`styles/base.css`). A container that shows the ring for a field inside it (`CaptureBox`, `ProjectCard`) sets `--ring-speed: 0ms` in its own focus rule.
- **A press** scales a button, pill or chip to `press-scale` (97%) while it is held.
- **Completing a task** fills its status glyph from `complete-scale` (60%) in `duration-normal`, wherever it is drawn (`StatusIcon`), as its title greys in `duration-medium`.
- **Progress** moves to its new value where it is: a `ProgressRing` in `duration-medium` on `ease-move`. A project's page sweeps its one large ring up from empty as it opens (500ms, `ease-surface`), the only thing a page animates in.
- Under `prefers-reduced-motion` every duration is 0ms, every scale (`press-scale`,
  `complete-scale`, `overlay-scale`, `dialog-scale`) 1 and every distance (`overlay-shift`, `dialog-shift`,
  `sheet-shift`) 0, and Motion drops its transforms: nothing moves, and every end state is the same. `data-motion='reduce'` on `<html>`
  does the same whatever the system says: Storybook's **Motion › Reduced** toolbar sets it, and
  each component's `ReducedMotion` story uses it.

### Iconography

- Every icon comes from `components/ui/icons.ts`, under a DevBrain name saying what it means (`Tasks`, `Filter`, `Delete`); code never imports an icon set (see [Icon](components/Icon.md)).
- Hugeicons' stroke rounded set at its 1.5 stroke: 16px in navigation, rows, buttons and menu items; 12px inside pills and small buttons; `currentColor`. Inactive and menu icons take `muted-foreground`; status icons their status token.
- Brand marks are image assets, never redrawn. The Logos group holds the DevBrain logomark in white for dark grounds and `neutral-950` for light grounds.

## Patterns

How the pages use the foundations. Sizes are given as their tokens; until a component's phase 2 step lands, its guide is the record of how it draws today.

### Detail pages

- **One column.** A task or project page is the title, then `PropertyRow` (properties on the first line, links on the second), the description and the content (subtasks and the task note; or the project's task groups). No side cards: a project's notes live in its Notes tab.
- **Centred column.** Task and note pages centre their document at `content-max-width` (720px), so moving between a task and its note never shifts the text. See Page widths.
- **Header actions stay put.** The star and the "…" menu sit at the right of the top bar on every detail page; nothing under them is covered, because the page has no side column.
- **One "…" menu for every detail page**, in the same order: the page's own actions, then Copy as Markdown, then Move to trash last. Favorite stays the star button, and there is no "Copy link": everything is local.
  - Task: Convert to project, Link to ›, Make subtask of ›, Duplicate (⌘D). A Linear task adds Open in Linear, Copy Linear URL and Detach from Linear before Move to trash; a detached one offers Reattach to Linear instead.
  - Project: New task, New note, Change color ›.
  - Note: Link to ›, Change project ›, Duplicate (⌘D), Show in Finder.
- **Note rows open a right-click menu** (no "…" button on the row): Open note (↵), Favorite (F), Change link ›, Change project ›, Copy as Markdown, then Move to trash.
- **Task rows and cards open a right-click menu**: Open task (↵), Status ›, Priority ›, Start date ›, Due date ›, Change project ›, Link to › (Change link › once linked), Favorite (F), Open parent task, Open project, then Move to trash (⌘⌫). Project rows: Open (↵), Status ›, Due date ›, Favorite (F), Move to trash (⌘⌫).
- **One label per action**, in every menu and bar: Change project (the selection bar's button is "Move", its short form), Link to / Change link, Due date. A date submenu offers the `DatePicker`'s quick picks with the day each lands on, then "Pick a date… ›" (a submenu holding the picker itself, a `DropdownMenuPanel`) and No date; a selection bar's Due date opens the picker.

### Lists

- **Strokeless rows.** No line between rows. A row is a `row-height` (36px) block with `radius-lg` corners that take `hover` when pointed at and `accent-tint` when selected. A `muted` band, tinted with the group's colour (5% in dark, 8% in light), heads each group, with `group-gap` (8px) above it.
- **One grid.** Every row is a CSS grid of named areas, its parts 8px apart, laid out as `TaskRow`'s: a 16px checkbox strip 8px from the edge, the status icon (or a row's glyph) in a 24px slot 32px in, the title from 64px, then the right side, its date right-aligned in a 60px column. `ListRow` (notes, projects, Trash), `TaskRowSkeleton` and `ListRowSkeleton` keep that geometry, so whatever shares a list lines up; the compact `LinkedTaskRow` and `DraftTaskRow` use the same kind of grid at their own sizes.
- **Title first.** The task name leads, then pills: a synced task's `SourcePill` (provider logo and key), a subtask's parent pill, and the subtask count (`ProgressRing` and "3/4"). Entity pills, priority and date stay on the right, as in Nova.
- **The status icon is a button.** Clicking it, or pressing `S` on a focused row, opens the `StatusMenu`; `1`, `2`, `3` pick. A synced task's status is its provider's, so its icon is not a button and opens no menu. An overdue task (open, due before today) keeps its icon; its date shows it, in `date-overdue`.
- **Leading control.** The selection checkbox lives in a strip left of the status icon. It appears on hover and keyboard focus, and on every row once anything is selected. `X` toggles the focused row.
- **Keys are the app's, not the row's.** ↑/↓, Home/End, ↵, `X`, `S`, `1`–`3`, `F` and ⌘⌫ are the default keymap's list commands (`src/renderer/keyboard`), so a Vim keymap can rebind them. `TaskRow` and `TaskList` bind no keys: the list exposes what the keys do (move focus, select, open the status menu) through its ref, and the page supplies open, status, favorite and trash.
- **Row states.** Rest, hover (`hover`), selected (`accent-tint`; neighbouring selected rows join into one block), keyboard focus (the hover fill with a 1px `focus-ring` line around the whole row, no halo: an inset shadow, so a row has no border and its paddings measure from its edge), completed (the title in `muted-foreground`, not struck through), overdue (the date in `date-overdue`), a subtask under its parent in the tasks pages' lists (indented, joined to it by guide lines: `TaskRow`'s tree).
- **Selection bar.** While rows are selected, a `SelectionBar` floats over the bottom of the list: the count, then Status, Priority, Due date (the `DatePicker`), Move (Change project), more, and clear.
- **Grouped list.** `GroupHeading` is a `group-height` (32px) band in one line, `muted` with the group's colour mixed in (5% in dark, 8% in light): the group's 14px icon in its colour, the title and the count ("Auth Overhaul 12"; an event adds its time, "Mitchell / Jesse 1:1 Today, 10:00 AM 1"), and a "+" on hover. In a grouped `TaskList` it sticks to the top of the list while its group scrolls.
- **Board.** Open `BoardColumn`s (no panel, 24px apart) hold borderless filled `BoardCard`s (`card`): the title, then the task's relations as the same pills a task row uses (source, subtasks, event or note, project), wrapping as needed, then priority (a pill with its gauge and name, as on the task page) and the date. Hover lightens the card, with no outline; completed cards go darker; each open column ends with a dashed "Add task" slot.
- **Toolbar values.** Toolbar buttons show their current choice after the label ("Status Open", "Priority High", "Display Due date"), as `default` buttons on the control surface. A list page's toolbar is the `ListToolbar` pieces: Status and a chip per filter that is set at the start (the chips that don't fit the row hide behind a count, "+2"), the Filter icon button and Display at the end, and no "New …" button (the title bar's New creates). In compact windows the values hide (the label stays, a status off its default shows as the pressed state, the value moves to the tooltip).
- **Long lists are virtualized and scroll on their own.** `TaskList` (flat and grouped), `NoteList`, `ProjectList`, each `BoardColumn` and `VirtualCardGrid` fill the height the page gives them and scroll there, under the page header, which never scrolls away; each board column scrolls by itself. `PageContent`'s `list` and `grid` layouts give them that height under the toolbar, so a list page never scrolls. They draw only what is in view, with `@tanstack/react-virtual`; rows are `row-height` tall, and focus and selection are kept by id so they survive scrolling. The grouped view is one list whose current heading sticks to its top. Each calls `onEndReached` near its last loaded rows to load the next page.
- **Pills stack when a row runs out of room.** The pills give way before the title: on each side of it they slide under one another, down to their icons, the last of each group on top; then that last pill shortens its label; then the title shortens, never below 48px wide. Pointing at a group of pills spreads that group back out and the title gives way to it, animated in `duration-slow`. The priority, the date and the status icon never give way, and the row keeps its `row-height`.

### Loading

A page's loading state is the page with its data left out, so nothing moves when the data arrives
("The page never jumps"). `docs/renderer/routing.md` ("Loading") says when each one shows.

- **The page's own frame, drawn for real:** its `Page` with its title, its header and toolbar
  (views, Filter, Display, tabs, New note: they need nothing read), and its layout (the column,
  the rail or the pill rows by `usePageSize()`, Home's centred column). Only what is read waits.
- **Rows come from the row's component,** which keeps its skeleton on its own grid
  (`TaskRowSkeleton`, `ListRowSkeleton` and the note, project and Trash rows' on it,
  `BoardColumnSkeleton`, `NoteCardSkeleton`, a property's name over a pill's placeholder), so a
  change to the row changes its skeleton. A page never lays out bars of its own.
- **A sheet** draws from the list's own row while its item loads, and otherwise from
  `SheetBodySkeleton` (the title, the property rows with their names, the description's line).
- **Its own count:** a section holds as many rows as it knows it will show (a task's subtasks),
  and none for an empty one.
- **One rule for every page, and no generic loading page:** a page waits for its data 100ms at
  most, then draws its own frame, and each part shows its own loading state at once: a list page
  its rows' skeleton under its header; a detail page its frame with placeholders for its values
  (`TaskPageLoading`, `NotePageLoading`, `ProjectLoading`), and so do Integrations and a
  provider's page; Home its logomark and composer, holding its greeting and section
  (`HomeRowSkeleton`); the calendar its grid under its loading bar (docs/renderer/routing.md,
  "Loading").
- **What the layout depends on is held:** the calendar's all-day row keeps the lines it last had
  while its items are read (`CalendarView`'s `allDayRows`), so the hours don't move.
- **After a moment:** a skeleton shows once a read has run 150ms, so a quick one never flickers.

### Home

Home answers "what matters right now". It is the one page with a voice: everything else is quiet so that it can be the one that isn't. It is one centred column, `home-max-width` (720px) wide, with no date line and no right-hand column, its parts 32px apart:

- **The logomark** (44px), then the greeting, 20px below it, in the 36px greeting title (`Heading variant="greeting"`), without a name: "Good morning", "Good afternoon" or "Good evening" by the time of day, and "Welcome to ‹workspace name›" in a new workspace (nothing in DevBrain knows the user's name; see the renderer plan, Home).
- **The summary,** one sentence at 15px in `muted-foreground`, 12px under the greeting: counts and names in `foreground-strong` medium ("**4 tasks**", "**Sprint Planning**"), overdue in `date-overdue` ("2 tasks are overdue"), and good news in `health-on-track` ("Nothing's due today", "Your day is clear"). It can mention what didn't make the section. Centred, at most 600px wide, and balanced when it runs to two lines (`text-wrap: balance`), so no word is left alone on the second.
- **The `CaptureBox`,** the composer, with its one-line tip under it: a panel of glass over the light, what to add (Task, Note, Event) as views, the text at 15px, the new item's properties as pills, and Add task, the page's one primary button. It holds the slot an AI prompt will take later, at the same footprint.
- **One section** (`HomeSection`): the one for what is coming up soonest, or what you just did (see Sections).
- **The footer,** centred in 12px `muted-foreground`: "Press ⌘K to search.", and, only while a calendar or Linear needs signing in again, "Google Calendar paused" with Reconnect (a small ghost button), 12px apart with no separator. Reconnect goes to that integration's page (`settings/integrations/$provider`), or to Integrations when more than one needs you ("Google Calendar and Linear paused").

- **The light behind it** (`HomeBackdrop`): the page's background carries a soft light that follows the time of day, as the greeting does. A sun crosses the top of the page from left to right (amber in the morning, a wide blue in the afternoon, red in the evening) over a wider sky, and at night only a dim indigo is left. It changes continuously, with no cut between the greeting's periods, drifts and breathes slowly, and stays put while the column scrolls. It is the only place a page's background is anything but `panel`.

Everything fits on one page without scrolling at the default window size (1200 × 800), and the column sits centred across and down the page.

**Sections.** Home shows one section, with at most three rows; the rest goes into an "N more due today" line. Each section has a header with its name and count ("Due today 4") and, optionally, a ghost link at the end ("All tasks →", "Calendar →", "All notes →", "All projects →"). Its rows are the other pages' rows, hanging out to the column's edge as a list's do. Which section shows follows what is coming up and what you have been doing. Each section has its trigger:

- **Meetings:** a meeting coming up, or in progress, or time scheduled for a task (the section is then **Schedule**).
- **Tasks:** a task due today, or overdue.
- **Projects due soon:** a project deadline coming up.
- **Recent notes:** a note you just created or edited.
- **Recent projects:** the open projects changed last, when there is no recent note.

When more than one applies, what comes due soonest wins: the next meeting, task due date or project deadline decides the section (an overdue task or a meeting in progress is due now). A recently edited note shows only when nothing is coming up, and the recent projects only when there is no such note. What the section leaves out can still be mentioned in the summary. "Get started" fills the slot in a new workspace with nothing to show.

- **Meetings:** `HomeMeetingRow`s, drawn from core's events, in columns that line up: the start, the calendar's colour as a short bar, the title, and when. When is the span, or for the next or current meeting a countdown ("In 12m", "Now"), amber (`date-today`) within the hour and while it runs. Join (a default sm button) shows on that one, from 5 minutes before the start until the end. Finished meetings drop off; tomorrow's first meeting is dimmed. Time scheduled for a task today is on the day beside the meetings: a row of the same kind, with the task's status icon in place of the colour bar (`glyph`), which opens the calendar at that time. With one among its rows the section is titled Schedule. A completed or cancelled task's time is left out. The meeting rows don't select.
- **Tasks** ("Due today"): what you can act on now, the tasks due today. Every overdue task is counted under the rows in `date-overdue` ("1 more due today · 2 tasks overdue"); with nothing due today, the section is "Overdue" and lists them. The rows are the Tasks page's `TaskRow`s in their `compact` form (no selection strip, no link pill), so the title keeps its room. They don't select: a row changes from itself, its menu and the list keys on the focused row. The link is "Focus →" while tasks are due today, and "All tasks →" when only overdue ones are left.
- **Recent notes:** three of the Notes page's `NoteCard`s in a row: the title, three lines of the preview, then its link or project and when it was edited.
- **Projects due soon** and **Recent projects:** `HomeRow`s: the folder in the project's colour, the name, a small progress bar, "3/12", then the due date or status.
- **Get started:** `SetupRow`s (Connect Google Calendar, Connect Linear, Start a project), each saying what it adds to Home. A row disappears once its step is done; the section has no link.

### Sizes

Three kinds of width, each with one tool. Nothing measures its own width with a `ResizeObserver`
or a media query to lay itself out (a component measuring whether its content fits, like the list
toolbar's chips or the calendar's header, is not a breakpoint and does its own):

- **The window's size** (`compact`, `medium`, `wide`): what the window's chrome does, such as the
  sidebar resting hidden, a sheet floating and a toolbar dropping its values. `WorkspaceShell`
  measures itself and gives it as `useWindowSize()` (`useWorkspaceShell().size`), and as
  `data-size` on the shell. The ranges are below.
- **The page's size** (`narrow`, `wide`): how a page lays itself out. `WorkspaceShell` measures the
  page's panel the same way, so the size already counts a docked sidebar and a docked sheet:
  narrow below `page-wide` (940px), wide from there, so the default window (1200px) with the sidebar docked is wide. A page reads `usePageSize()`, and its CSS
  the panel's `data-page-size` (`[data-page-size='narrow'] .rail`), as container queries can't
  read variables; neither repeats the number. A task's page puts its properties in a rail of cards beside
  the content while wide, and pill rows under the title while narrow; a project's Overview puts its
  rail of cards beside the work, or under it. A third size is added when a page needs one.
  Outside a shell the page is wide.
- **A component's own width:** a container query in the component (`@container`), when how it
  lays itself out depends only on the room it is given wherever it is placed (`TaskNoteCard`
  stacks below 440px). Its guide says so.

Stories and tests pin the sizes rather than sizing a frame: `WorkspaceShell`'s `size` and
`pageSize` props, or `PinnedShellSizesContext` above a layout that renders the shell itself (the
routing tests' `startApp(…, { pageSize })`).

#### Window sizes

The window is never smaller than `window-min-width` × `window-min-height` (960 × 640). Three ranges:

- **Wide (`breakpoint-wide`, 1280px and up):** everything as designed. Sheets dock beside the page.
- **Medium (1080–1279px):** as wide today. The sidebar rests docked and sheets dock.
- **Compact (960–1079px):**
  - The sidebar rests hidden, and opens as a drawer over the page (see below).
  - Sheets float over the page instead of docking.
  - Toolbar values hide, and card grids (the Notes and Projects card views) drop to two columns.
- **The sidebar has two states:** docked (`sidebar-width`, 240px, the page beside it) or hidden. The user hides and shows it with ⌘\ or the sidebar toggle at any width; a sidebar the user hid stays hidden at any width, and in compact windows it rests hidden. While it's hidden:
  - Its column slides shut and the page's panel widens; the title bar above (the title bar's start, the sidebar toggle, back and forward) stays as it is, so the toggle never moves.
  - The sidebar opens as a drawer over the page, drawn as a floating sheet is (`dialog`, the `edge` outline, rounded on the page's side), the window's full height with the window's controls on top of it, and the `backdrop` dimming the page behind it. Pointing at the toggle, or at an 8px strip along the window's left edge, peeks at it after 200ms, so a passing pointer doesn't; it closes 300ms after the pointer leaves it. A peek leaves focus where it was.
  - Clicking the toggle or ⌘\ pins the drawer open in compact windows, and docks the sidebar where the window is wide enough. Clicking inside a peeking drawer, or moving focus into it, pins it too. Esc, a click outside or picking a page closes it. Keyboard users open it with the toggle or ⌘\.
- **At every size:** the week view keeps all seven days unless Hide weekends is on (Settings › Calendar, `calendar.hideWeekends`), since hiding days could hide events; the day columns narrow instead. With Hide weekends on and events on the visible week's weekend, the header says so ("2 events on the weekend") with a link that shows the weekend. Long text ends in "…" at its own width: pill labels before titles, titles before dates, and the title bar's search field cuts the page's title short. Sheets and dialogs scroll inside themselves at the minimum height, and the selection bar and toasts sit on the window's bottom edge. Document pages cap their content and centre it in the page (see Page widths); workspace pages use the full width.

### Window frame

The window draws its own title bar, a `title-bar-height` (44px) strip across the top (the
`WorkspaceShell`'s: the `WindowBar` with the workspace and the sidebar toggle, back and forward,
the search field showing the page's title, New, and the page's actions, docked sidebar or hidden;
`AppShell`'s outside a workspace), and leaves room for the window controls the system draws. Main reads the
height from the token (generated into `src/common/theme.ts`), so the system's controls follow it. Main sets the frame up per platform
(`src/main/runtime/window-chrome.ts`); the page reads the platform from `WindowFrameProvider`
(`src/renderer/components/lib/platform.ts`), and the Storybook toolbar picks one.

- **macOS** (the designs): no title bar; the system draws the traffic lights in the 68px slot the
  strip keeps at its top left (52px of lights, then 16px clear), centred down it (16px from the
  top of the 44px strip).
- **Windows:** no title bar; Windows draws minimise, maximise and close (138px, as tall as the
  title bar, on the title bar's `canvas` colour with `foreground` symbols) over the top right, so
  maximise keeps its snap layouts. A menu button takes the traffic lights' place and pops up the
  app menu, as there is no menu bar. The page's actions in the title bar stop 16px short of the
  buttons. Sheets start under the title bar, a panel beside the page's, so a sheet's own close never
  sits beside the window's. Outside a workspace the `AppShell`'s page colour shows around the
  buttons, which differs from `canvas` by one small step (`#f5f5f5` on white in light, black on
  `neutral-950` in dark).
- **Linux:** the system frame, with its title bar and the menu bar, sits above the page. The strip
  has no start (no traffic lights, no menu button); a docked sheet is a panel under it, as on macOS.

**Text is selected only where it is the user's.** As in a native app, the chrome (the sidebar,
rows, cards, pills, buttons, headings, menus) can't be selected and keeps the arrow pointer over its
labels; fields (`input`, `textarea`) and the editor (anything `contenteditable`, its read-only form
included) can, with the text cursor. Links and images can't be dragged out of the window. Both are set once in `src/renderer/styles/base.css`; a component doesn't set
`user-select` unless it is a control inside a selectable area (the editor's callout and code block
headers).

**A press on the title bar closes what's open,** as a press anywhere else does. A drag region's
presses go to the system to move the window and never reach the page, so while a layer that
closes on a press outside it is open (`DropdownMenu`, `ContextMenu`, `Select`, `Popover`, `Dialog`,
`Command`), nothing drags the window. Those components mark their open layer `data-light-dismiss`
and `base.css` does the rest; a new one of that kind marks itself the same way. The rule turns off
the drag regions by name, so an element that sets `-webkit-app-region: drag` (the title bars) also
marks itself `data-drag-region`. It doesn't name `*`: a `:has()` on the root with `*` after it
restyles the whole document whenever an element is added anywhere.

Keys are written as on macOS ("⌘K", "⌘⇧X"). `Kbd`, menu shortcuts and the tooltips that show keys
name them for the platform: "Ctrl+K", "Ctrl+Shift+X" on Windows and Linux (`formatKeys`).

### Browser pages

The pages the OAuth loopback serves to the browser at the end of a sign-in (finishing the
connection, sign-in not completed, unexpected sign-in link, nothing here) are one template,
`src/main/core/integrations/oauth/page.html`, filled in by `pages.ts`. They are drawn as the
`AppShell` header, centred on the page: the `Logomark` (40px), the title 38px under it
(30px semibold `foreground-strong`) and one 14px `muted-foreground` line 8px under that, in a column
at most 480px wide on `panel`. They follow the browser's light or dark preference, not the
app's theme setting.

The Finishing page opens on "Finishing the connection…" and its one script swaps the title and the
line for how the sign-in ended ("You're signed in", or the outcome's own title and message, such as
"Wrong account"), and the tab's title with them. It changes only their text, never the layout.

Beyond the Finishing page's request for the outcome they load nothing, and their
`Content-Security-Policy` refuses anything more: the styles are inline and the logomark assets are
imported with `?raw` and inlined as data URIs (Vite reads `?raw` in the main build, in Vitest and in scripts run with `scripts/run-with-vite.mts`). Their colours and font stack
come from `tokens.json` through `npm run tokens` (`BROWSER_PAGE_COLOURS` and `BROWSER_PAGE_FONT` in
`src/common/theme.ts`); Inter shows where it is installed, and the page falls back along
`--font-sans` otherwise.

### Page widths

Two kinds of page, one rule each:

- **Document pages centre a capped column**, like Notion: a note and a task at `content-max-width` (720px), Settings and Integrations too. Home centres its own column at `home-max-width` (720px), and down the page as well while it fits (see Home). The header (breadcrumb, star, "…" menu) still spans the page; on a wide window the margins grow and the column keeps its width. Menus anchored to the content (the slash menu, pickers under the property pills) move with it.
- **Workspace pages use the full width**: lists, the board, the calendar, and a project's page (its 1056px column of task groups and tabs nearly fills the window already).

### Scrollbars

**A scrollbar never takes width.** Every area that scrolls (a Home or document page, a `TaskList`, a board column, a `VirtualCardGrid`, the sidebar, a sheet's body, every menu: `DropdownMenu`, `ContextMenu`, `Select`, `Command` and the editor's suggestion menus) scrolls inside a `ScrollArea`, whose thin scrollbar is drawn over its right edge and shows only while it scrolls or is pointed at. A page has one scroller: its list, or a Home or document page's `PageContent`, never the page around them. The native scrollbar is hidden, so a list's rows reach the same edge on every platform: macOS overlays its own, but Windows and Linux (and macOS set to always show them) would otherwise take about 15px from the content.

### Components

- Reach for the shadcn component first; DevBrain components are compositions of them (a task row is a Checkbox, icons and pills on a `row-height` row).
- Every relation and property is a pill. Plain text is never clickable.
- `ToggleGroup` for an immediate choice from a short set, and for a page's sections (`variant="views"`).
- Confirm irreversible actions in an AlertDialog; offer Undo in a Toast for reversible ones.

### Content

- The words themselves (characters, case, one name per thing, errors, empty states) are `docs/copy.md`.
- Write in the user's terms: tasks, projects, notes, events, workspaces.
- Buttons and menu items are verbs. Everything is in sentence case: buttons ("New task", "Show in Finder", "Create project"), menu items, headings and labels ("Turn into", "Due date"). Only the native app menu follows the platform's title case.
- Name the platform's things as the platform does, with `usePlatformWords` (`components/lib/platform.ts`), as the menu bar does: "Show in Finder", "Show in Explorer" or "Show in File Manager"; "this Mac", "this PC" or "this computer". The designs are drawn for macOS.
- Address the user as "you", without a name: "Good morning" / "**Sprint Planning** starts in 12 minutes. You have **4 tasks** due today, and 2 tasks are overdue."
- Dates are short and worded through `useFormat()`: a task's due date in a list or on the board is always the date ("Jul 1", "Dec 2025" in another year, from `formatListDate`), with today and overdue in its colour; elsewhere (hover cards, pickers, Home) due dates read "Today", "Tomorrow", "In 3 days" within a week, else "Jul 1"; times "10:30 AM" (or "10:30" on a 24 hour clock); edits and countdowns "2h ago", "In 12m".
- A destructive confirmation says what happens to linked items and how to undo it.
- **Feedback:** confirm what can't be undone, and nothing the user is already doing (`Dialog.md`, its checklist); toast what you can't see, one line saying what happened, the name in the description, every failure included (`Toast.md`, "When to toast"); say a lasting state on the page, not in a toast.
- Empty values are invitations: "Add a description…", "+ Add start date". No emoji.

### How this system is built

- **shadcn/ui on Base UI.** shadcn now ships an official Base UI version of its components (`apps/v4/registry/bases/base/ui`). DevBrain uses those components, with Base UI's `render` prop in place of `asChild` and Base UI's data attributes (`data-checked`, `data-pressed`, `data-active`, `data-highlighted`, `data-open`) for state.
- **A style is a stylesheet.** shadcn's components carry fixed class hooks (`cn-button`, `cn-button-size-default`, `cn-dropdown-menu-item`, …) and each style fills them in from one CSS file. DevBrain Nova is that file, written in plain CSS against DevBrain's tokens: no Tailwind.
- **Components sit in a cascade layer; their callers don't.** The components' styles are in the `components` layer, so a page restyles one with a plain class of its own, which wins whatever its specificity or the order the stylesheets load in. A component restyling another's part uses the `overrides` layer, which comes after it. `src/renderer/components/README.md` ("Rules") has the details.
- **One deliberate rename.** shadcn's `default` button is filled; DevBrain's `default` is the quiet button and the filled one is `primary`.
- **Entity components take core's shapes.** A task row takes a `TaskListItem` as core returns it (`<TaskRow task={item} />`), a note card a `NoteListItem`, a project card a `Project` and its `ProjectStats`, an event row an `Event`. Each component's prop is a `Pick` of the shared type in `src/common/types` (`TaskRowData`, `NoteCardData`, …), and it works out what it draws: overdue from the status, the due date and `now`; the words for dates from `useFormat()`; colours with `resolveColor`, which takes a swatch name or a `#rrggbb` checked with `hexColorSchema` and falls back otherwise. Statuses and priorities are core's enums (`TaskStatus`, `TaskPriority`, `ProjectStatus`, `ProjectHealth`); overdue is not a status but something a row derives.
- **Dates come from one `FormatProvider`** (`components/lib/format.tsx`: luxon for dates and times, `Intl.RelativeTimeFormat` for relative times). It supplies a clock, ticking each minute so "In 12m" counts down, and the 12 or 24 hour clock from settings; components read the clock at the precision they need (`useFormat()` for due dates and overdue, which moves at midnight; `useFormat('minute')` for relative times), so a task row does not re-render every minute; the app mounts it once, and Storybook mounts it at a fixed `now` of 22 Jun 2026, 9:48 AM (the Clock menu in the toolbar switches 12 and 24 hour). Relative times use `Intl.RelativeTimeFormat` in its narrow style ("2h ago", "In 12m", "Yesterday") rather than luxon's `toRelative`, whose English is fixed ("2 hr. ago"). Where these libraries' wording differs from a Figma string, the design follows them rather than hand-formatting dates.
