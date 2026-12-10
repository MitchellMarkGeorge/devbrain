/*
 * Every icon DevBrain draws, under DevBrain's own names. A component imports its icons from here,
 * never from an icon set (ESLint enforces it), so a change of set touches this file only.
 *
 * A name says what the icon means in DevBrain (`Tasks`, `Filter`, `Delete`), not what it shows.
 * Two names may point at the same glyph (`Delete` and `Trash`) when they mean different things, so
 * either can change without the other. Shapes with no meaning of their own (chevrons, arrows, the
 * editor's marks) keep a descriptive name.
 *
 * The glyphs are Hugeicons' free "stroke rounded" set (@hugeicons/core-free-icons), chosen by
 * meaning and checked side by side (docs/design-system/proposals/quiet/icons.md). Each is a
 * component drawn at Hugeicons' 1.5 stroke in `currentColor`; `Icon` and `renderIcon`
 * (./Icon/Icon.tsx) size it. Where a name has no good match in the set, it is drawn here, in the
 * same 24px grid, stroke and rounded ends: today only the window's caption buttons.
 */
import {
  createElement,
  forwardRef,
  type ForwardRefExoticComponent,
  type RefAttributes,
  type SVGProps,
} from 'react';
import {
  Activity01Icon,
  Alert02Icon,
  AlertCircleIcon,
  ArrowDataTransferVerticalIcon,
  ArrowDown01Icon,
  ArrowDown02Icon,
  ArrowDownWideNarrowIcon,
  ArrowExpand01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  ArrowShrink01Icon,
  ArrowUp02Icon,
  ArrowUpDownIcon,
  ArrowUpNarrowWideIcon,
  ArrowUpRight01Icon,
  AtIcon,
  BaselineIcon,
  Calendar03Icon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  CalendarRangeIcon,
  CalendarRemove01Icon,
  CalendarXIcon,
  Cancel01Icon,
  CancelCircleIcon,
  ChartNoAxesColumnIncreasingIcon,
  CheckmarkCircle02Icon,
  ChevronUpIcon,
  CircleDotIcon,
  CircleIcon,
  CircleSlashIcon,
  ClipboardCopyIcon,
  Clock01Icon,
  CloudIcon,
  CloudOffIcon,
  CodeIcon,
  Copy01Icon,
  CopyPlusIcon,
  CornerDownLeftIcon,
  CornerDownRightIcon,
  CornerLeftUpIcon,
  CornerUpLeftIcon,
  DashedLineCircleIcon,
  DatabaseIcon,
  Delete02Icon,
  Download01Icon,
  DragDropVerticalIcon,
  Edit02Icon,
  EraserIcon,
  ExternalLinkIcon,
  File02Icon,
  FilterIcon,
  Flag02Icon,
  Folder01Icon,
  FolderInputIcon,
  FolderKanbanIcon,
  FolderOpenIcon,
  GitPullRequestIcon,
  GridViewIcon,
  GripHorizontalIcon,
  Heading01Icon,
  Heading02Icon,
  Heading03Icon,
  HelpCircleIcon,
  Home07Icon,
  Image01Icon,
  InboxIcon,
  InfoIcon,
  InsertColumnLeftIcon,
  InsertColumnRightIcon,
  InsertRowDownIcon,
  InsertRowUpIcon,
  KanbanIcon,
  KeyRoundIcon,
  Layout01Icon,
  LayoutDashboardIcon,
  LayoutListIcon,
  LightbulbIcon,
  Link01Icon,
  Link02Icon,
  LinkSquare02Icon,
  ListChecksIcon,
  ListCollapseIcon,
  ListIcon,
  ListOrderedIcon,
  ListTodoIcon,
  Loading03Icon,
  Location01Icon,
  LogInIcon,
  Menu01Icon,
  MessageSquareWarningIcon,
  MinusSignIcon,
  MoreHorizontalIcon,
  OctagonAlertIcon,
  PanelTopIcon,
  PauseCircleIcon,
  PencilEdit02Icon,
  PencilLineIcon,
  PilcrowIcon,
  PlayIcon,
  Plug01Icon,
  PlusSignIcon,
  QuoteIcon,
  RefreshCwIcon,
  ReloadIcon,
  RepeatIcon,
  ScrollTextIcon,
  Search01Icon,
  Settings01Icon,
  ShapesIcon,
  SidebarLeftIcon,
  SlidersHorizontalIcon,
  Sofa01Icon,
  SortingAZ02Icon,
  SortingNineOneIcon,
  SortingOneNineIcon,
  SortingZA01Icon,
  SquareKanbanIcon,
  StarIcon,
  StrikethroughIcon,
  Sun03Icon,
  TableIcon,
  Target02Icon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextBoldIcon,
  TextItalicIcon,
  Tick02Icon,
  Timer02Icon,
  TypeIcon,
  UnderlineIcon,
  Undo02Icon,
  UnfoldLessIcon,
  UnfoldMoreIcon,
  Unlink02Icon,
  UserGroupIcon,
  Video01Icon,
  WifiOff01Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons';

/** A glyph on a 24px grid: its SVG elements and their attributes, as Hugeicons ships them. */
type IconSvgObject = readonly (readonly [string, Readonly<Record<string, string | number>>])[];

/** What an icon takes: an SVG's props, its size in px (24 by default) and an optional stroke. */
export interface IconComponentProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string;
  /** replaces the set's 1.5, for the rare glyph drawn heavier or lighter (a checkbox's tick) */
  strokeWidth?: number | string;
}

/** An icon component this module exports, as `Icon` and slots that take an `IconSource` accept. */
export type IconComponent = ForwardRefExoticComponent<
  IconComponentProps & RefAttributes<SVGSVGElement>
>;

/** The component that draws a glyph. */
function icon(name: string, glyph: IconSvgObject): IconComponent {
  const Component = forwardRef<SVGSVGElement, IconComponentProps>(function Icon(
    { size = 24, strokeWidth, children, ...props },
    ref,
  ) {
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        ...props,
      },
      ...glyph.map(([tag, attrs], i) => {
        const shape: Record<string, string | number> = { ...attrs };
        delete shape.key;
        if (strokeWidth != null && 'strokeWidth' in shape) shape.strokeWidth = strokeWidth;
        return createElement(tag, { ...shape, key: i });
      }),
      children,
    );
  });
  Component.displayName = name;
  return Component;
}

// DevBrain's own: the window's caption buttons, as Windows and Linux draw them (thin, square ends
// rounded like the set's)
const line = { stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' } as const;
const WINDOW_MINIMIZE: IconSvgObject = [['path', { d: 'M5 12h14', ...line }]];
const WINDOW_MAXIMIZE: IconSvgObject = [
  ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, ...line, strokeLinejoin: 'round' }],
];
const WINDOW_CLOSE: IconSvgObject = [['path', { d: 'M18 6 6 18M6 6l12 12', ...line }]];

// Pages and the things on them: the sidebar, search's "Go to", empty states, entity glyphs
export const Home = icon('Home', Home07Icon);
export const Tasks = icon('Tasks', CheckmarkCircle02Icon);
export const Notes = icon('Notes', File02Icon);
export const Projects = icon('Projects', Folder01Icon);
export const Calendar = icon('Calendar', Calendar03Icon);
export const Focus = icon('Focus', Target02Icon);
export const Search = icon('Search', Search01Icon);
export const Trash = icon('Trash', Delete02Icon);
export const Settings = icon('Settings', Settings01Icon);
export const Help = icon('Help', HelpCircleIcon);
export const Integrations = icon('Integrations', ZapIcon);
export const Inbox = icon('Inbox', InboxIcon);
export const Activity = icon('Activity', Activity01Icon);

// Settings' sections
export const General = icon('General', Layout01Icon);
export const Preferences = icon('Preferences', SlidersHorizontalIcon);
export const ImportExport = icon('ImportExport', FolderInputIcon);
export const Storage = icon('Storage', DatabaseIcon);

// A task's, note's, project's or event's properties
export const Status = icon('Status', DashedLineCircleIcon);
export const Priority = icon('Priority', ChartNoAxesColumnIncreasingIcon);
export const Flag = icon('Flag', Flag02Icon);
export const CalendarDate = icon('CalendarDate', Calendar03Icon);
export const Scheduled = icon('Scheduled', CalendarClockIcon);
export const NotScheduled = icon('NotScheduled', CalendarXIcon);
export const NoDate = icon('NoDate', CalendarRemove01Icon);
export const DateRange = icon('DateRange', CalendarRangeIcon);
export const Today = icon('Today', CalendarCheckIcon);
export const Time = icon('Time', Clock01Icon);
export const Duration = icon('Duration', Timer02Icon);
export const Repeat = icon('Repeat', RepeatIcon);
export const Place = icon('Place', Location01Icon);
export const Meeting = icon('Meeting', Video01Icon);
export const Attendees = icon('Attendees', UserGroupIcon);
export const Mention = icon('Mention', AtIcon);
export const ParentTask = icon('ParentTask', CornerDownRightIcon);
export const MakeSubtask = icon('MakeSubtask', CornerLeftUpIcon);
export const PromoteSubtask = icon('PromoteSubtask', CornerUpLeftIcon);
export const PullRequest = icon('PullRequest', GitPullRequestIcon);
export const Synced = icon('Synced', CloudIcon);
export const Checklist = icon('Checklist', ListChecksIcon);
export const Kind = icon('Kind', ShapesIcon);
export const Edited = icon('Edited', PencilLineIcon);
export const Favorite = icon('Favorite', StarIcon);
export const Response = icon('Response', CheckmarkCircle02Icon);
export const Weekday = icon('Weekday', Sun03Icon);
export const Weekend = icon('Weekend', Sofa01Icon);

// States: a project's health, a status that isn't drawn by `StatusIcon`, a sync, an outcome
export const Success = icon('Success', CheckmarkCircle02Icon);
export const Circle = icon('Circle', CircleIcon);
export const CircleDot = icon('CircleDot', CircleDotIcon);
export const OnHold = icon('OnHold', PauseCircleIcon);
export const None = icon('None', CircleSlashIcon);
export const Alert = icon('Alert', AlertCircleIcon);
export const Failed = icon('Failed', CancelCircleIcon);
export const Warning = icon('Warning', Alert02Icon);
export const Info = icon('Info', InfoIcon);
export const Spinner = icon('Spinner', Loading03Icon);
export const Offline = icon('Offline', CloudOffIcon);
export const NoConnection = icon('NoConnection', WifiOff01Icon);
export const Connect = icon('Connect', Plug01Icon);

// Actions: buttons and menu items
export const Add = icon('Add', PlusSignIcon);
export const Created = icon('Created', PlusSignIcon);
export const Close = icon('Close', Cancel01Icon);
export const More = icon('More', MoreHorizontalIcon);
export const Delete = icon('Delete', Delete02Icon);
export const Edit = icon('Edit', Edit02Icon);
export const NewNote = icon('NewNote', PencilEdit02Icon);
export const AddDate = icon('AddDate', CalendarPlusIcon);
export const NewEvent = icon('NewEvent', CalendarPlusIcon);
export const Copy = icon('Copy', Copy01Icon);
export const Duplicate = icon('Duplicate', CopyPlusIcon);
export const CopyAsMarkdown = icon('CopyAsMarkdown', ClipboardCopyIcon);
export const Clear = icon('Clear', EraserIcon);
export const LinkTo = icon('LinkTo', Link01Icon);
export const LinkExisting = icon('LinkExisting', Link02Icon);
export const Unlink = icon('Unlink', Unlink02Icon);
export const Open = icon('Open', LinkSquare02Icon);
export const OpenExternal = icon('OpenExternal', ExternalLinkIcon);
export const OpenIn = icon('OpenIn', ArrowUpRight01Icon);
export const OpenFolder = icon('OpenFolder', FolderOpenIcon);
export const Folder = icon('Folder', Folder01Icon);
export const ProjectAction = icon('ProjectAction', FolderKanbanIcon);
export const Expand = icon('Expand', ArrowExpand01Icon);
export const Shrink = icon('Shrink', ArrowShrink01Icon);
export const Restore = icon('Restore', Undo02Icon);
export const Reload = icon('Reload', ReloadIcon);
export const Syncing = icon('Syncing', RefreshCwIcon);
export const SignIn = icon('SignIn', LogInIcon);
export const ApiKey = icon('ApiKey', KeyRoundIcon);
export const Log = icon('Log', ScrollTextIcon);
export const Workspaces = icon('Workspaces', LayoutListIcon);
export const Download = icon('Download', Download01Icon);
export const Play = icon('Play', PlayIcon);

// Lists: views, filters, sorting, grouping
export const Filter = icon('Filter', FilterIcon);
export const Display = icon('Display', SlidersHorizontalIcon);
export const List = icon('List', ListIcon);
export const Cards = icon('Cards', GridViewIcon);
export const Board = icon('Board', KanbanIcon);
export const BoardSquare = icon('BoardSquare', SquareKanbanIcon);
export const BoardColumns = icon('BoardColumns', KanbanIcon);
export const Overview = icon('Overview', LayoutDashboardIcon);
export const Sort = icon('Sort', ArrowUpDownIcon);
export const SortOrder = icon('SortOrder', ArrowDataTransferVerticalIcon);
export const SortAscending = icon('SortAscending', ArrowUpNarrowWideIcon);
export const SortDescending = icon('SortDescending', ArrowDownWideNarrowIcon);
export const ChevronsUpDown = icon('ChevronsUpDown', UnfoldMoreIcon);
export const ChevronsDownUp = icon('ChevronsDownUp', UnfoldLessIcon);
export const CollapseAll = icon('CollapseAll', ListCollapseIcon);
export const DragHandle = icon('DragHandle', DragDropVerticalIcon);
export const DragHandleHorizontal = icon('DragHandleHorizontal', GripHorizontalIcon);

// The editor: blocks, marks, callouts and tables
export const PlainText = icon('PlainText', TypeIcon);
export const Paragraph = icon('Paragraph', PilcrowIcon);
export const Heading1 = icon('Heading1', Heading01Icon);
export const Heading2 = icon('Heading2', Heading02Icon);
export const Heading3 = icon('Heading3', Heading03Icon);
export const BulletedList = icon('BulletedList', ListIcon);
export const NumberedList = icon('NumberedList', ListOrderedIcon);
export const TodoList = icon('TodoList', ListTodoIcon);
export const Quote = icon('Quote', QuoteIcon);
export const Code = icon('Code', CodeIcon);
export const Picture = icon('Picture', Image01Icon);
export const Bold = icon('Bold', TextBoldIcon);
export const Italic = icon('Italic', TextItalicIcon);
export const Underline = icon('Underline', UnderlineIcon);
export const Strikethrough = icon('Strikethrough', StrikethroughIcon);
export const TextColour = icon('TextColour', BaselineIcon);
export const AlignLeft = icon('AlignLeft', TextAlignLeftIcon);
export const AlignCenter = icon('AlignCenter', TextAlignCenterIcon);
export const AlignRight = icon('AlignRight', TextAlignRightIcon);
export const Tip = icon('Tip', LightbulbIcon);
export const Important = icon('Important', MessageSquareWarningIcon);
export const Caution = icon('Caution', OctagonAlertIcon);
export const Table = icon('Table', TableIcon);
export const HeaderRow = icon('HeaderRow', PanelTopIcon);
export const InsertRowAbove = icon('InsertRowAbove', InsertRowUpIcon);
export const InsertRowBelow = icon('InsertRowBelow', InsertRowDownIcon);
export const InsertColumnLeft = icon('InsertColumnLeft', InsertColumnLeftIcon);
export const InsertColumnRight = icon('InsertColumnRight', InsertColumnRightIcon);
export const SortNumbersAscending = icon('SortNumbersAscending', SortingOneNineIcon);
export const SortNumbersDescending = icon('SortNumbersDescending', SortingNineOneIcon);
export const SortLettersAscending = icon('SortLettersAscending', SortingAZ02Icon);
export const SortLettersDescending = icon('SortLettersDescending', SortingZA01Icon);
export const Enter = icon('Enter', CornerDownLeftIcon);

// The window: Windows' and Linux's caption buttons (WindowBar) are DevBrain's own, drawn in the
// platform's thin shapes rather than taken from the icon set; then the menu and the sidebar toggle
export const WindowMinimize = icon('WindowMinimize', WINDOW_MINIMIZE);
export const WindowMaximize = icon('WindowMaximize', WINDOW_MAXIMIZE);
export const WindowClose = icon('WindowClose', WINDOW_CLOSE);
export const Menu = icon('Menu', Menu01Icon);
export const ToggleSidebar = icon('ToggleSidebar', SidebarLeftIcon);

// Plain shapes
export const Minus = icon('Minus', MinusSignIcon);
export const Divider = icon('Divider', MinusSignIcon);
export const Check = icon('Check', Tick02Icon);
export const ChevronDown = icon('ChevronDown', ArrowDown01Icon);
export const ChevronUp = icon('ChevronUp', ChevronUpIcon);
export const ChevronLeft = icon('ChevronLeft', ArrowLeft01Icon);
export const ChevronRight = icon('ChevronRight', ArrowRight01Icon);
export const ArrowLeft = icon('ArrowLeft', ArrowLeft02Icon);
export const ArrowRight = icon('ArrowRight', ArrowRight02Icon);
export const ArrowUp = icon('ArrowUp', ArrowUp02Icon);
export const ArrowDown = icon('ArrowDown', ArrowDown02Icon);
