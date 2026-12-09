/*
 * A proposal tool, not the design system: Hugeicons (stroke rounded, the free set) standing in for
 * Lucide, to try the softer set in context. Storybook resolves `lucide-react` here only when run
 * with STORYBOOK_ICONS=hugeicons (.storybook/main.ts); the app and the default Storybook never do.
 * Every Lucide icon is re-exported as it is, and those named below are replaced by their Hugeicons
 * counterpart, drawn at Hugeicons' 1.5 stroke with Lucide's props (size, color, className).
 */
import { createElement, forwardRef, type SVGProps } from 'react';
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  ArrowUpDownIcon,
  ArrowUpRight01Icon,
  AtIcon,
  Calendar03Icon,
  CalendarRemove01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Copy01Icon,
  CopyPlusIcon,
  CornerDownRightIcon,
  DashedLineCircleIcon,
  DatabaseIcon,
  Delete02Icon,
  DragDropVerticalIcon,
  File02Icon,
  FilterIcon,
  Flag02Icon,
  Folder01Icon,
  FolderAddIcon,
  FolderInputIcon,
  FolderOpenIcon,
  HelpCircleIcon,
  Home01Icon,
  KanbanIcon,
  Layout01Icon,
  Link01Icon,
  LinkSquare02Icon,
  Loading03Icon,
  ArrowExpand01Icon,
  Menu01Icon,
  MinusSignIcon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
  PlayIcon,
  Plug01Icon,
  PlusSignIcon,
  ReloadIcon,
  RepeatIcon,
  Search01Icon,
  Settings01Icon,
  SidebarLeftIcon,
  SlidersHorizontalIcon,
  Sofa01Icon,
  StarIcon,
  Sun03Icon,
  Target02Icon,
  Task01Icon,
  TextBoldIcon,
  TextItalicIcon,
  Tick02Icon,
  Undo02Icon,
  UnfoldMoreIcon,
  Unlink01Icon,
  UserGroupIcon,
  Video01Icon,
  WifiDisconnected01Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons';

export * from 'lucide-react/icons';

type Node = readonly (readonly [string, Readonly<Record<string, string | number>>])[];
interface Props extends SVGProps<SVGSVGElement> {
  size?: number | string;
  absoluteStrokeWidth?: boolean;
}

/** A Lucide-shaped component drawing a Hugeicons node, at its own 1.5 stroke. */
function huge(node: unknown, name: string) {
  const Icon = forwardRef<SVGSVGElement, Props>(function Icon(props, ref) {
    // Lucide's stroke props are dropped: Hugeicons keep their own 1.5
    const { size = 24, color, className, style, children, ...rest } = props;
    const svgProps: SVGProps<SVGSVGElement> & { absoluteStrokeWidth?: boolean } = { ...rest };
    delete svgProps.strokeWidth;
    delete svgProps.absoluteStrokeWidth;
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        className: ['lucide', className].filter(Boolean).join(' '),
        style: color ? { color, ...style } : style,
        'aria-hidden': svgProps['aria-label'] ? undefined : true,
        ...svgProps,
      },
      ...(node as Node).map(([tag, attrs], i) => {
        const shape: Record<string, string | number> = { ...attrs };
        delete shape.key;
        return createElement(tag, { ...shape, key: i });
      }),
      children,
    );
  });
  Icon.displayName = name;
  return Icon;
}

export const ArrowDownUp = huge(ArrowUpDownIcon, 'ArrowDownUp');
export const ArrowLeft = huge(ArrowLeft02Icon, 'ArrowLeft');
export const ArrowRight = huge(ArrowRight02Icon, 'ArrowRight');
export const ArrowUpRight = huge(ArrowUpRight01Icon, 'ArrowUpRight');
export const AtSign = huge(AtIcon, 'AtSign');
export const Bold = huge(TextBoldIcon, 'Bold');
export const Calendar = huge(Calendar03Icon, 'Calendar');
export const CalendarClock = huge(Calendar03Icon, 'CalendarClock');
export const CalendarDays = huge(Calendar03Icon, 'CalendarDays');
export const CalendarX2 = huge(CalendarRemove01Icon, 'CalendarX2');
export const Check = huge(Tick02Icon, 'Check');
export const ChevronDown = huge(ArrowDown01Icon, 'ChevronDown');
export const ChevronLeft = huge(ArrowLeft01Icon, 'ChevronLeft');
export const ChevronRight = huge(ArrowRight01Icon, 'ChevronRight');
export const ChevronsUpDown = huge(UnfoldMoreIcon, 'ChevronsUpDown');
export const CircleAlert = huge(AlertCircleIcon, 'CircleAlert');
export const CircleCheck = huge(CheckmarkCircle02Icon, 'CircleCheck');
export const CircleDashed = huge(DashedLineCircleIcon, 'CircleDashed');
export const CircleHelp = huge(HelpCircleIcon, 'CircleHelp');
export const CircleX = huge(CancelCircleIcon, 'CircleX');
export const Clock = huge(Clock01Icon, 'Clock');
export const Clock3 = huge(Clock01Icon, 'Clock3');
export const Copy = huge(Copy01Icon, 'Copy');
export const CopyPlus = huge(CopyPlusIcon, 'CopyPlus');
export const CornerDownRight = huge(CornerDownRightIcon, 'CornerDownRight');
export const Crosshair = huge(Target02Icon, 'Crosshair');
export const Database = huge(DatabaseIcon, 'Database');
export const Ellipsis = huge(MoreHorizontalIcon, 'Ellipsis');
export const FileText = huge(File02Icon, 'FileText');
export const Flag = huge(Flag02Icon, 'Flag');
export const Folder = huge(Folder01Icon, 'Folder');
export const FolderInput = huge(FolderInputIcon, 'FolderInput');
export const FolderOpen = huge(FolderOpenIcon, 'FolderOpen');
export const FolderPlus = huge(FolderAddIcon, 'FolderPlus');
export const GripVertical = huge(DragDropVerticalIcon, 'GripVertical');
export const House = huge(Home01Icon, 'House');
export const Italic = huge(TextItalicIcon, 'Italic');
export const KanbanSquare = huge(KanbanIcon, 'KanbanSquare');
export const LayoutDashboard = huge(Layout01Icon, 'LayoutDashboard');
export const Link = huge(Link01Icon, 'Link');
export const Link2 = huge(Link01Icon, 'Link2');
export const ListFilter = huge(FilterIcon, 'ListFilter');
export const ListTodo = huge(Task01Icon, 'ListTodo');
export const LoaderCircle = huge(Loading03Icon, 'LoaderCircle');
export const Maximize2 = huge(ArrowExpand01Icon, 'Maximize2');
export const Menu = huge(Menu01Icon, 'Menu');
export const Minus = huge(MinusSignIcon, 'Minus');
export const PanelLeft = huge(SidebarLeftIcon, 'PanelLeft');
export const PanelTop = huge(Layout01Icon, 'PanelTop');
export const Play = huge(PlayIcon, 'Play');
export const Plug = huge(Plug01Icon, 'Plug');
export const Plus = huge(PlusSignIcon, 'Plus');
export const Repeat = huge(RepeatIcon, 'Repeat');
export const RotateCcw = huge(Undo02Icon, 'RotateCcw');
export const RotateCw = huge(ReloadIcon, 'RotateCw');
export const Search = huge(Search01Icon, 'Search');
export const Settings = huge(Settings01Icon, 'Settings');
export const SlidersHorizontal = huge(SlidersHorizontalIcon, 'SlidersHorizontal');
export const Sofa = huge(Sofa01Icon, 'Sofa');
export const SquareArrowOutUpRight = huge(LinkSquare02Icon, 'SquareArrowOutUpRight');
export const SquarePen = huge(PencilEdit02Icon, 'SquarePen');
export const Star = huge(StarIcon, 'Star');
export const SunMedium = huge(Sun03Icon, 'SunMedium');
export const Trash2 = huge(Delete02Icon, 'Trash2');
export const TriangleAlert = huge(Alert02Icon, 'TriangleAlert');
export const Unlink = huge(Unlink01Icon, 'Unlink');
export const Users = huge(UserGroupIcon, 'Users');
export const Video = huge(Video01Icon, 'Video');
export const WifiOff = huge(WifiDisconnected01Icon, 'WifiOff');
export const X = huge(Cancel01Icon, 'X');
export const Zap = huge(ZapIcon, 'Zap');
