# Quiet: the rail as a card (Phase 4)

**Built** (Part B): the component (`PropertyRail`, a stacked `PropertyList`, `PropertyGroup`'s
`labelHidden`, the tokens `rail-card` and `rail-card-edge`), then the task page, then the project
page. The decisions are at the end.

The rail beside a task's page and a project's Overview, where the page is wide
(`usePageSize() === 'wide'`, from `page-wide`'s 940px), as a card: the properties stacked, each
name over its value, with no group headings. The user liked this in the hub's mock (a CSS override
on **Screens/TaskDetail › Task detail – rail**), in light, without the "Properties" and "Linked"
headings. This settles the mock's weak spots: its height, its faint edge in light, and how its
groups part without headings.

Stories: **Proposals/Quiet/Rail card**, built from the real components (`PropertyGroup`,
`PropertyList`, `PropertyField`, `PropertyValue`, `PropertyAddMenu`, the pills); what they don't draw
yet is in `QuietRailCard.module.css`, each rule naming where it would move.

**Builds on #465** (the synced task page), not yet merged: priority always shows ("No priority"),
"+ Add" ends Properties and offers only what the rail draws, and every value starts where a pill's
contents do. The proposed rails here have those; "today" is the code as it is. Nothing here changes
what #465 decided.

## Before and after

| Today (light)                                              | Proposed (light)                                  | Proposed (dark)                                   |
| ---------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| ![Today](rail-card-task-page-before-light.png)             | ![Task page](rail-card-task-page-light.png)       | ![Task page, dark](rail-card-task-page-dark.png)  |
| ![Project, today](rail-card-project-page-before-light.png) | ![Project page](rail-card-project-page-light.png) | ![Project, dark](rail-card-project-page-dark.png) |

| A synced task (light)                                | A task in the trash                               | A synced project                                           |
| ---------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| ![Synced](rail-card-task-page-synced-light.png)      | ![Trashed](rail-card-task-page-trashed-light.png) | ![Synced project](rail-card-project-page-synced-light.png) |
| **A synced task (dark)**                             |                                                   |                                                            |
| ![Synced, dark](rail-card-task-page-synced-dark.png) |                                                   |                                                            |

**The narrowest wide page** (940px of page), where the content column is at its narrowest and the
rail keeps its 272px:

| Today                                                   | Proposed                                            | The project page                                      |
| ------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------- |
| ![Today, 940](rail-card-task-page-940-before-light.png) | ![Proposed, 940](rail-card-task-page-940-light.png) | ![Project, 940](rail-card-project-page-940-light.png) |

**Narrower** (872px of page), the pill rows under the title, **unchanged**:

| A local task                                    | A synced task (dark)                                   | The project page                                            |
| ----------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- |
| ![Narrow](rail-card-task-page-narrow-light.png) | ![Narrow, synced](rail-card-task-page-narrow-dark.png) | ![Project, narrow](rail-card-project-page-narrow-light.png) |

## The rails, side by side

Today, the card stacked (decided) and the card as rows; a local task, then a synced Linear
task:

| Light                                   | Dark                                         |
| --------------------------------------- | -------------------------------------------- |
| ![Task rails](rail-card-task-light.png) | ![Task rails, dark](rail-card-task-dark.png) |

Every task the rail draws, in the decided card: a local task, one just made, a synced Linear
task (its Linear group, "No priority", no "+ Add"), and one in the trash (nothing to add):

| Light                               | Dark                                     |
| ----------------------------------- | ---------------------------------------- |
| ![Cases](rail-card-cases-light.png) | ![Cases, dark](rail-card-cases-dark.png) |

The project page's Overview rail: status, start, due (overdue), Progress ("3 of 12 · 25%") and
Overdue; then a project synced from Linear, with its Linear group:

| Light                                         | Dark                                               |
| --------------------------------------------- | -------------------------------------------------- |
| ![Project rails](rail-card-project-light.png) | ![Project rails, dark](rail-card-project-dark.png) |

## The decisions

### 1. The card: the card ground in light, the field's fill in dark (decided)

| Light: no fill (the mock), `field-fill`, the card ground, decided | Dark                                   |
| ----------------------------------------------------------------- | -------------------------------------- |
| ![Fill](rail-card-fill-light.png)                                 | ![Fill, dark](rail-card-fill-dark.png) |

- **Decided (the user): in light, the card ground, `card` outlined in `edge`,** the recipe of the
  note cards, Home's cards and `TaskNoteCard`. It is neutral-50 on the white page, so the card reads
  by its fill, not by a faint edge alone; the pills sit on it as white chips. **In dark, the field's
  fill:** `field-fill` (white at 3%) in the control's ring (`control-edge`), as `SettingsGroup`
  (the user, after first choosing no fill).
- **Not `field-fill`** (`SettingsGroup`'s and `ProjectCard`'s rectangle that holds rows, with
  `control-edge` and `shadow-control`): in light it is white on white, so it reads as the mock did,
  the ring alone. `control-fill`, which the brief suggested, is the same white in light.
- **Radius `radius-xl` (12px)**, a card's, not the mock's 16px, which is `radius-2xl`, the dialogs'
  and the palette's. **Padding `space-4` (16px) all round**, the cards' and the rows' inset, not the
  mock's 18px 20px 20px (18px is not a step).
- **Two new tokens (Part B),** as the fill differs by theme: `rail-card` (dark: `{field-fill}`; light:
  `{card}`) and `rail-card-edge` (dark: `{control-edge}`; light: `{edge}`), the edge drawn as an
  inset ring so it takes no room. The stories set the same two as local properties.
- **Contrast.** The card groups what is already grouped, so its edge carries no meaning of its own
  and needs no 3:1 (WCAG 1.4.11): each value keeps its own pill edge, as today. The names stay in
  `muted-foreground` at 12px, which holds 4.5:1 on what is under them: 7:1 or more on `card` in
  light, and on the panel itself in dark.

### 2. Stacked (decided)

- **Decided: stacked,** as the user liked: each name in 12px `muted-foreground` over its value,
  a name 12px under the value above it (`space-3`) and 4px over its own (`space-1`). The value starts
  at the column's edge, as the name does: a pill's capsule at the edge, its glyph 8px in; a read-only
  value's glyph 8px in too (#465). **A value with no glyph ("2d ago" under "Synced") starts at 8px
  too** (the user): #465's 26px, where the other values' words start, looks odd stacked, with
  nothing beside it. In the sheet's rows #465's 26px stays.
- **Why:** the value gets the card's whole width, 240px. As rows in the card, the name column takes
  88px and the card 32px, leaving 152px, and "Thu, Dec 17, 2:00 PM" is cut (it is cut at today's
  184px already: B5 in review 4.1). Stacked, nothing in the rail is cut.
- **What it costs:** height. A local task with everything set is about 490px stacked, against 320px
  today and in rows; a synced task about 400px against 260px. It is still whole at a 760px window, and
  a task just made (status, priority, "+ Add") is 170px. The rail keeps to the top as the page scrolls,
  as now.
- **Rows in the card** are shown beside it in every comparison: compact, but the card then adds a
  frame without adding room.

### 3. Groups without headings: a hairline

| Space alone, a hairline (recommended), a card each (light) | Dark                                       |
| ---------------------------------------------------------- | ------------------------------------------ |
| ![Groups](rail-card-groups-light.png)                      | ![Groups, dark](rail-card-groups-dark.png) |

- **Recommended: a hairline between groups,** in `border`, with the card's 16px above and below it,
  as `SettingsGroup` parts its rows. Stacked, every name already has 12px above it, so space alone
  (24px) reads as one more gap in one long list. A card for each group is three frames for what is
  one item's details.
- **Each group keeps its name, not a heading** (the user, on Part B): the group is a `section` named
  by its `aria-label`, a region a screen reader finds by name, with no `h2`, hidden or drawn
  (`PropertyGroup`'s `heading={false}`). The page's outline is then the title and the column's
  sections; the rail is not in it.

### 4. "+ Add", and an empty property

- **"+ Add" ends Properties, inside the card,** 12px under its last value and above the hairline, as
  #465 decided (it offers only what the rail draws). A synced task and a trashed one have none.
- **An empty property invites only through "+ Add"**, as decided for the sheet ("only what's set"):
  no "Add due date" rows. A task just made is Status, Priority and "+ Add"; the project page's "No
  tasks" stays a value in the empty grey, with "Move tasks here" in "+ Add".

### 5. The sheet stays a plain list (decided)

| Plain (decided), in the card as rows, stacked (light) | Dark                                     |
| ----------------------------------------------------- | ---------------------------------------- |
| ![Sheet](rail-card-sheet-light.png)                   | ![Sheet, dark](rail-card-sheet-dark.png) |

- **Decided: no card in the sheet.** The sheet is already a panel 380px wide whose properties lead
  its body; a card there is a frame inside a frame and narrows the rows by 32px. Stacked pushes the
  description down by about 250px, when the sheet is for working on the item beside the page. This
  keeps what the user decided for the sheet: its properties are one plain list.
- The page and the sheet then differ in their frame, not in their parts: the same names, values,
  pills and "+ Add", in the same order.

### 6. Hover and focus of a value in the card

| Focused from the keyboard           | Pointed at ("Public API")           |
| ----------------------------------- | ----------------------------------- |
| ![Focus](rail-card-focus-light.png) | ![Hover](rail-card-hover-light.png) |

- **Unchanged:** a value is its pill, with the pill's own hover and focus ring, and the project's and
  the event's chevron, as everywhere else. The card adds no hover of its own: it is not a button.
- **Kept, in light (the user):** a pill's hover fill (`control-fill-hover`, neutral-50) is the card's
  own ground, so on the card a pointed-at pill shows its hover by its edge (`control-edge-hover`) and
  its words (`foreground-strong`), not its fill. No new hover token. Dark is unaffected.
- **The 24px hit areas** stay: every pill is `control-sm` (24px), and stacked, each sits alone on its
  line with its name above.

### 7. The card's top, and its loading state

- **The card's top sits level with the title's top** (`align-items: flex-start` on the layout), not on
  the title's baseline as the plain rail does: on the baseline, the card's edge rises above the title.
- **Loading:** `TaskPageLoading` and `ProjectOverviewSkeleton` draw the same card, stacked, with the
  names drawn and the values' pills as placeholders, so nothing moves when the item arrives (**The
  rail loading**).

  ![Loading](rail-card-loading-light.png)

## What it touches, beside #465

#465 and this both change the rail. Shared files, kept to the least here:

- `components/detail/PropertyRow` (`PropertyRow.tsx`, `.module.css`, its stories, `PropertyRow.md`):
  #465 changes `PropertyValue`'s inset and `PropertyGroup`'s "+ Add"; this adds a stacked
  `PropertyList` and the card.
- `features/tasks/components/detail/TaskRail.tsx` and the project page's `ProjectRail`.
- `pages.md`: a pointer under Task page and Project page, away from #465's section.

## Part B, once approved (stacked PRs)

1. **The component** (`components/detail/PropertyRow`): `PropertyList`'s `layout="stacked"`;
   `PropertyGroup`'s `heading={false}` (named by `aria-label` alone); a `PropertyRail` that draws the
   groups in the card with a hairline between them; a value with no glyph at 8px when stacked. Its
   stories and `PropertyRow.md`. The tokens `rail-card` and `rail-card-edge` in `tokens.json`.
2. **The task page:** `TaskRail` in `PropertyRail`, stacked; `TaskPageLoading`'s rail; the layout's
   top alignment; **Screens/TaskDetail**'s rail stories. The sheet's `TaskPropertyList` is unchanged.
   Routing tests: the page's outline (the rail's groups out of it) and the rail's contents.
3. **The project page:** `ProjectRail` and `ProjectOverviewSkeleton` the same; **Screens/Projects**'
   Overview.

Then the task and project e2e flows, and the website's screenshots where a page they show changes
(not committed here).

## Decided (the user, on the proposal)

1. **The card:** the card ground (`card` in `edge`) in light; in dark, the field's fill
   (`field-fill`) in the control's ring.
2. **Stacked,** not rows in the card.
3. **A pill's hover on the card** stays as it is: in light, its edge and words carry it.
4. **A value with no glyph** ("2d ago") starts at 8px when stacked, not #465's 26px.
5. **The sheet** stays a plain list.
6. **No headings in the rail** (on Part B): each group is a `section` named by its `aria-label`, with
   no `h2`, not even a visually hidden one.
