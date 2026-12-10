# Quiet: icons

DevBrain draws its icons with Lucide (`lucide-react`) at a 1.75 stroke. Lucide's line ends are
round, but its corners are sharp and its shapes literal (the crosshair, the folder's tab, the bin's
ribs), so beside the redesign's rounded capsules and soft surfaces it reads a little hard. The
decision is **Hugeicons** (chosen December 2026, Phosphor Regular the fallback), the free "stroke rounded" set (MIT, about 4,600 icons): every corner and
join rounded, simpler and rounder shapes, a 1.5 stroke.

## How the sets compared

The twenty icons DevBrain uses most, at the app's 16px, in seven sets (dark shown; light in the
same folder):

![Seven icon sets](icons-sets.png)

- **Hugeicons (stroke rounded):** the softest by a clear margin, without turning childish.
- **Phosphor Regular:** softer than Lucide and more conservative; its weights include a filled
  one (a filled current page in the sidebar). The runner-up.
- **Phosphor Light:** too thin at 16px, fading in dark.
- **Lucide at 1.5:** a one-line change, only a little lighter; the shapes stay sharp.
- **Tabler, Iconoir:** no softer than Lucide; Iconoir lacks some of DevBrain's icons.

## In context

Lucide on the left, Hugeicons on the right, in the proposal's own screens:

![The sidebar and Tasks, dark](icons-tasks.png)

![The sidebar and Tasks, light](icons-tasks-light.png)

![A task's sheet](icons-sheet.png)

![An event's card](icons-card.png)

The trial ran across Storybook through a shim that stood in for `lucide-react`; it was removed when
the app moved to Hugeicons (`components/ui/icons.ts`), and every story now draws with them.

## What stays DevBrain's own

The status glyphs (`StatusIcon`), the priority gauge (`PriorityIcon`), the progress ring and the
providers' logos are drawn in-house. They sit well beside Hugeicons already; when the set changes,
their strokes move to 1.5 and their corners take Hugeicons' radius, so they read as one family.

## Moving the app to it

See the [implementation plan](implementation-plan.md), step 1.5.
