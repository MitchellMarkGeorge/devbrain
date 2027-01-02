# Changelog

How DevBrain's design system got here. The [README](README.md) describes the system as it is.

## January 2027: task row pills shorten, and no longer stack

A task row short of room slid its pills under one another, and spread a group back out when it was
pointed at, moving the title. Now nothing overlaps and pointing moves nothing. Labels shorten, down
to about four letters; a label that would be shorter can't be read, so it goes all at once and the
pill is its icon alone, one pill at a time from the left of the side's; then the title shortens. A
pill that is an icon is named by its hover card. The parent's pill ends the title's pills, after
the key and the subtask count.

## December 2026: no key in the title bar's search

The title bar's search field ended in a ⌘K key, on every page. It is gone, so the field holds only
its icon and the page's title. ⌘K still opens search, and the field still announces it.

## December 2026: links in the editor

A link in a note's text was the text's own colour over a grey underline, and read as underlined
text. It is the accent now, over a quiet underline of it: the one place the accent is text, for
"this goes somewhere". Pointing at a link, or putting the caret in it, shows its `LinkCard`: the
address, with Open, Copy, Edit and Remove. The `FormatToolbar` sits over the selected text's
first line, centred on what is selected there, and goes under the selection when there is no room
above, so it never covers selected text.

## December 2026: a quieter dark

Dark's text and state colours were louder than light's: near-white text and bright amber and lime
on the dark page. The surfaces stayed as they were; what is drawn on them came down. Titles went from `neutral-200` to
`neutral-300` (13.4:1 on the panel, from 15.7:1), the body's colour, which stayed; a title leads by
its weight. Muted text went from `neutral-400` to `neutral-500` (4.2:1,
from 7.7:1): a deliberate exception to AA, held to 3:1 on every surface, and the placeholder's
grey in dark; a pill's label, prefix and suffix got their own `badge-foreground`, `neutral-400` in dark, a step above it. A pill has no fill at rest in dark (`pill-fill-amount`): its
edge alone draws it. `primary` and the switch's thumb went to `neutral-300`.

An overdue date, which a list repeats down its rows, is `red-400` at 80%, the rest `neutral-500`.

Amber text (today and warnings) went to `amber-600` and on track to `lime-600`. The amber glyphs
(in progress, at risk) took light's `amber-700`, so they are one colour in both themes, and
`health-completed` joined `status-completed` on `green-600`. Light is unchanged.

## December 2026: OKLCH

The palette is stored as Tailwind v4 defines it, in `oklch()`, rather than as hex, and every
family the tokens use is there in full (red, orange, amber, lime, green, emerald, sky, blue,
indigo, violet, pink and neutral, 50 to 950). Steps outside sRGB now show in full on a wide-gamut
screen; an sRGB screen shows them as before. Every `color-mix()` (the tokens' opacities and the
board card's lift, the components' tints, hovers and edges, and the website's) mixes `in oklab`
rather than `in srgb`. Hex is generated only for the native window (`src/common/theme.ts`), and
`npm run contrast` reads oklch and oklab and measures each colour clipped to sRGB.

## December 2026: Quiet, phase 1 (tokens)

The tokens of the "Quiet" direction ([audit](audit-2026-12.md),
[plan](proposals/quiet/implementation-plan.md)) became the system's, in four steps:

- **1.1 Surfaces and text.** `canvas`, `panel`, `overlay`, `dialog` and `backdrop`; three text tiers.
  Light's canvas went from `neutral-50` to `neutral-100`, its body text from `neutral-950` to
  `neutral-700` (then `neutral-800` in 1.3, so long text sits clearly above muted text) and its muted text from `neutral-500` to `neutral-600` (`neutral-500` was 4.3:1 on
  the `neutral-100` surfaces).
- **1.2 The control surface and the accent.** `control-*`, `hover`, `field-fill`, the blue
  `accent` with `accent-tint` and `focus-ring`, `primary-hover`, `on-primary`, `danger`,
  `check-edge`, `switch-*`, `nav-current`, `group-band` and the surface shadows. shadcn's `accent`,
  a hover grey, became `item-hover`. Light's red text went to `red-700` and its in-progress glyph
  to `amber-700`.
- **1.3 Type, size and radius.** 13px UI text (`text-sm`; `text-body` keeps 14px for the editor),
  title sizes by job, Inter as a variable font with its Display cut; 36px rows, 28px controls, a
  240px sidebar; the concentric radii 6 / 8 / 12 / 16. shadcn's names that had become aliases
  were removed: `background` (now `panel`), `sidebar` (`canvas`), `popover` (`dialog`), `destructive` (`danger`), `primary-foreground` (`on-primary`), each surface's
  `*-foreground` and `subtle-foreground` (a text tier), `sidebar-ring` (`ring`), `control-xs` and
  `control-2xs` (`control-sm`), `radius-sm` (`radius-md`). Light's body text went to `neutral-800`;
  dark's in-progress and completed glyphs to `amber-500` and `green-600`, as the proposal draws them.
  The plan's `scrim` is named `backdrop`, as Base UI, shadcn and the DOM (`::backdrop`) name it.

- **1.4 Motion.** `duration-instant` (80ms), `duration-medium` (200ms) and `ease-move` join the
  three durations and two curves, all now in `tokens.json` and written to `tokens.ts` for Motion;
  `motion` is a dependency, set up once at the root (`MotionProvider`).

## November 2026: the Figma audit

Dark's hand-set greys became Tailwind steps (`#111111` to `neutral-950`, `#0d0d0d` to `black`,
`#1a1a1a` to `neutral-900`, `#888888` to `neutral-400`); `subtle-foreground`, under AA in dark,
became an alias of `muted-foreground`; in dark, entity pills lost their fill.

## DevBrain Nova Lists

DevBrain's design system: shadcn's Nova style with DevBrain's colours, glyphs and signature components, plus the quiet list behaviours. (It was developed as "DevBrain Nova Lists" and replaces the first DevBrain system and DevBrain Nova.) Everything you see outside a list is Nova (its sizes, type, corners, outlines, quiet buttons, entity pills, sidebar and toolbar); lists drop their strokes and gain a clickable status, a real selected state, whole-row focus, a grouped layout and a calmer board card.

### What came from Nova and what stayed DevBrain

**From Nova** (shadcn v4 registry, `style-nova.css`):

- **Sizes.** 32px is the default for buttons, inputs, selects, segmented controls and sidebar items; 28px `sm` and menu items; 24px `xs`, `icon-xs` and pills; 36px `lg`. Rows are 48px (`row-height`).
- **Type.** Controls, menus, inputs, labels, rows and descriptions use 14px (`text-sm`): medium for buttons, labels and tabs, regular for rows and menu items. Badges, metadata, shortcuts and menu labels use 12px. Dialog and card titles are 16px medium.
- **Corners.** shadcn's 10px radius scale: `radius-md` (8px) for items inside a control, `radius-lg` (10px) for controls, menus and popovers, `radius-xl` (14px) for cards, dialogs, sheets and toasts.
- **Edges.** Raised surfaces (cards, menus, popovers, dialogs, sheets, toasts) take the translucent `edge` outline, Nova's `ring-foreground/10` (8% in dark), instead of a solid line, so they read on any ground.
- **Lines are translucent.** In dark, `border` is `foreground` at 8% and `input` at 12%, a step under shadcn's white at 10% and 15% so lines are as quiet as light's `neutral-200`: a divider, a field or a pill outline still shows on the page, on a card and on a hovered row alike.
- **Cards are filled.** `card` is one small step above the page: `neutral-900` on `neutral-950` in dark, `neutral-50` on the white page in light, outlined with `edge`.
- **Fields.** Inputs, selects, checkboxes and the quiet default button sit on `input-fill` (`foreground` at 4% in dark, none in light) with an `input` outline, so they are findable at rest.
- **Destructive.** `destructive` is a red tint (20%) with red text, never a solid red.
- **Dialogs.** 16px padding and gap, 384px wide, with the actions in a footer band (`muted` at 50% over a `border-strong` line). They hang about 160px from the top of the window (create dialogs 140px, the ⌘K search 120px), centred on the whole window, ignoring the sidebar (Figma centres them over the page beside it; the window was chosen instead).
- **Focus.** shadcn's ring, unchanged: the border turns `ring` with a 3px `ring` halo at 50%.

**Kept from DevBrain** (these make it DevBrain, not stock shadcn):

- **Colour.** Every colour token: the soft black neutral ground (`neutral-950`, with the sidebar's canvas a step darker, black), `foreground` at neutral-300, the status, priority, health and date colours, the six swatches, and the red `now-indicator`. (Red is one shade in dark and workspace tiles use the 900 steps: see Colour.)
- **Type family.** Inter for everything; 30px and 24px titles.
- **The logomark.**
- **Glyphs.** `StatusIcon`, `PriorityIcon`, `HealthIcon` and `ProgressRing`, each status with its own shape and colour.
- **The quiet default button.** `default` is still DevBrain's quiet bordered button, drawn as Nova's dark outline button; the filled style stays `primary`, rarely used.
- **Entity pills.** Every relation is an outlined pill (shadcn's outline badge) with an entity icon or the calendar's colour bar. Its fill (`pill-fill`) is none in dark, so the outline alone marks it, and white in light, a chip on cards and hovered rows (in dark it was the page colour until Nov 2026).
- **The segmented control.** In dark, `ToggleGroup` is outlined segments on the page colour (Nova's are a muted track); light keeps shadcn's muted track with a white thumb. For quick choices: views, calendar range, settings values.
- **Section switchers.** The search dialog's type filter is shadcn's outline ToggleGroup: separate outlined buttons 8px apart, the current one filled in `item-hover`. Settings has no tabs: each section is a page, listed in the settings' own sidebar, which takes the app's place while they are open (Current workspace's sections apart from All workspaces'). A project's Overview / Tasks / Notes are `Tabs variant="ghost"`: quiet 28px pills at the card's top left with no outline or underline, the current one filled in `item-hover`.
- **The dark tooltip.** Nova inverts tooltips; DevBrain keeps them dark with an outline.
- **Lists.** Entity pills, priority and date on the right of every row (the rows themselves follow the list behaviours below).
- **Planning views.** The board, the time grid, event blocks and the mini calendar with its red "today".
- **Sidebar.** The workspace tile, the outlined active item, and full-size Recents and Favorites.
