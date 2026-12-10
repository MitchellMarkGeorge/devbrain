/*
 * The icons the site draws, under the app's names, with the glyph the app uses for each
 * (src/renderer/components/ui/icons.ts): Hugeicons' free stroke rounded set, at the app's
 * @hugeicons/core-free-icons version. A name the app has must point at the same glyph as there;
 * change the two together. The last group is the site's own (platforms, docs, changelog).
 * `Icon.astro` draws them.
 */
import {
  ArrowRight02Icon,
  BookOpen01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  CircleIcon,
  ComputerIcon,
  ComputerTerminal01Icon,
  CornerDownLeftIcon,
  Download01Icon,
  File02Icon,
  Folder01Icon,
  Home01Icon,
  KanbanIcon,
  LaptopIcon,
  Search01Icon,
  WorkHistoryIcon,
} from '@hugeicons/core-free-icons';

/** A glyph on a 24px grid: its SVG elements and their attributes, as Hugeicons ships them. */
export type Glyph = readonly (readonly [string, Readonly<Record<string, string | number>>])[];

// The app's names
export const Home: Glyph = Home01Icon;
export const Tasks: Glyph = CheckmarkCircle02Icon;
export const Notes: Glyph = File02Icon;
export const Projects: Glyph = Folder01Icon;
export const Calendar: Glyph = Calendar03Icon;
export const Search: Glyph = Search01Icon;
export const Board: Glyph = KanbanIcon;
export const Download: Glyph = Download01Icon;
export const Enter: Glyph = CornerDownLeftIcon;
export const ArrowRight: Glyph = ArrowRight02Icon;
// a task that isn't started: what StatusIcon draws (its `Circle`)
export const NotStarted: Glyph = CircleIcon;

// The site's own
export const Docs: Glyph = BookOpen01Icon;
export const Changelog: Glyph = WorkHistoryIcon;
export const Laptop: Glyph = LaptopIcon;
export const Monitor: Glyph = ComputerIcon;
export const Terminal: Glyph = ComputerTerminal01Icon;
