/*
 * Every icon DevBrain draws, under DevBrain's own names. A component imports its icons from here,
 * never from an icon set (ESLint enforces it), so a change of set touches this file only.
 *
 * A name says what the icon means in DevBrain (`Tasks`, `Filter`, `Delete`), not what it shows.
 * Two names may point at the same glyph today (`Delete` and `Trash`) when they mean different
 * things, so either can change without the other. Shapes with no meaning of their own (chevrons,
 * arrows, the editor's marks) keep a descriptive name.
 *
 * Each is drawn by `Icon` / `renderIcon` (./Icon/Icon.tsx) at DevBrain's stroke. Today every name is a
 * Lucide icon (lucide-react); the Quiet redesign moves them to Hugeicons
 * (docs/design-system/proposals/quiet/icons.md).
 */

/** An icon component this module exports, as `Icon` and slots that take an `IconSource` accept. */
export type { LucideIcon as IconComponent, LucideProps as IconComponentProps } from 'lucide-react';

// Pages and the things on them: the sidebar, search's "Go to", empty states, entity glyphs
export {
  House as Home,
  CircleCheck as Tasks,
  FileText as Notes,
  Folder as Projects,
  Calendar,
  Crosshair as Focus,
  Search,
  Trash2 as Trash,
  Settings,
  CircleHelp as Help,
  Zap as Integrations,
  Inbox,
  Activity,
} from 'lucide-react';

// Settings' sections
export {
  PanelTop as General,
  SlidersHorizontal as Preferences,
  FolderInput as ImportExport,
  Database as Storage,
} from 'lucide-react';

// A task's, note's, project's or event's properties
export {
  CircleDashed as Status,
  ChartNoAxesColumnIncreasing as Priority,
  Flag,
  CalendarDays as CalendarDate,
  CalendarClock as Scheduled,
  CalendarX as NotScheduled,
  CalendarX2 as NoDate,
  CalendarRange as DateRange,
  CalendarCheck as Today,
  Clock as Time,
  Timer as Duration,
  Repeat,
  MapPin as Place,
  Video as Meeting,
  Users as Attendees,
  AtSign as Mention,
  CornerDownRight as ParentTask,
  CornerLeftUp as MakeSubtask,
  CornerUpLeft as PromoteSubtask,
  GitPullRequest as PullRequest,
  Cloud as Synced,
  ListChecks as Checklist,
  Shapes as Kind,
  PencilLine as Edited,
  Star as Favorite,
  CircleCheck as Response,
  SunMedium as Weekday,
  Sofa as Weekend,
} from 'lucide-react';

// States: a project's health, a status that isn't drawn by `StatusIcon`, a sync, an outcome
export {
  CircleCheck as Success,
  Circle,
  CircleDot,
  CirclePause as OnHold,
  CircleSlash as None,
  CircleAlert as Alert,
  CircleX as Failed,
  TriangleAlert as Warning,
  Info,
  LoaderCircle as Spinner,
  CloudOff as Offline,
  WifiOff as NoConnection,
  Plug as Connect,
} from 'lucide-react';

// Actions: buttons and menu items
export {
  Plus as Add,
  Plus as Created,
  X as Close,
  Ellipsis as More,
  Trash2 as Delete,
  Pencil as Edit,
  SquarePen as NewNote,
  CalendarPlus as AddDate,
  CalendarPlus as NewEvent,
  Copy,
  CopyPlus as Duplicate,
  ClipboardCopy as CopyAsMarkdown,
  Eraser as Clear,
  Link as LinkTo,
  Link2 as LinkExisting,
  Unlink,
  SquareArrowOutUpRight as Open,
  ExternalLink as OpenExternal,
  ArrowUpRight as OpenIn,
  FolderOpen as OpenFolder,
  Folder,
  FolderKanban as ProjectAction,
  Maximize2 as Expand,
  Minimize2 as Shrink,
  RotateCcw as Restore,
  RotateCw as Reload,
  RefreshCw as Syncing,
  LogIn as SignIn,
  KeyRound as ApiKey,
  ScrollText as Log,
  LayoutList as Workspaces,
  Download,
  Play,
} from 'lucide-react';

// Lists: views, filters, sorting, grouping
export {
  ListFilter as Filter,
  SlidersHorizontal as Display,
  List,
  LayoutGrid as Cards,
  Kanban as Board,
  SquareKanban as BoardSquare,
  KanbanSquare as BoardColumns,
  LayoutDashboard as Overview,
  ArrowUpDown as Sort,
  ArrowDownUp as SortOrder,
  ArrowUpNarrowWide as SortAscending,
  ArrowDownWideNarrow as SortDescending,
  ChevronsUpDown,
  ChevronsDownUp,
  ListCollapse as CollapseAll,
  GripVertical as DragHandle,
  GripHorizontal as DragHandleHorizontal,
} from 'lucide-react';

// The editor: blocks, marks, callouts and tables
export {
  Type as PlainText,
  Pilcrow as Paragraph,
  Heading1,
  Heading2,
  Heading3,
  List as BulletedList,
  ListOrdered as NumberedList,
  ListTodo as TodoList,
  Quote,
  Code,
  Image as Picture,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Baseline as TextColour,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Lightbulb as Tip,
  MessageSquareWarning as Important,
  OctagonAlert as Caution,
  Table,
  PanelTop as HeaderRow,
  BetweenHorizontalStart as InsertRowAbove,
  BetweenHorizontalEnd as InsertRowBelow,
  BetweenVerticalStart as InsertColumnLeft,
  BetweenVerticalEnd as InsertColumnRight,
  ArrowUp01 as SortNumbersAscending,
  ArrowDown10 as SortNumbersDescending,
  ArrowUpAZ as SortLettersAscending,
  ArrowDownZA as SortLettersDescending,
  CornerDownLeft as Enter,
} from 'lucide-react';

// The window: Windows' and Linux's caption buttons, drawn thinner (WindowBar), and the menu
export {
  Minus as WindowMinimize,
  Square as WindowMaximize,
  X as WindowClose,
  Menu,
  PanelLeft as ToggleSidebar,
} from 'lucide-react';

// Plain shapes
export {
  Minus,
  Minus as Divider,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
