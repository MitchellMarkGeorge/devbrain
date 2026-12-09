/**
 * A proposal, not the design system: stand-ins for the "Quiet" direction's building blocks
 * (buttons, segmented controls, fields, menus, popovers, tooltips), shared by its stories. They draw
 * how each would look; behaviour (menus that open, keys, focus management) stays with the design
 * system's components, which these would restyle: `ui/Button`, `ui/IconButton`, `ui/ToggleGroup`,
 * `ui/Input`, `ui/DropdownMenu`, `ui/ContextMenu`, `ui/Popover`, `ui/Tooltip`.
 *
 * Menus and popovers are drawn open, in place, as pictures of their open state.
 */
import { isValidElement, type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Copy,
  CopyPlus,
  FileText,
  Flag,
  Folder,
  FolderInput,
  Link2,
  Plus,
  Search,
  SunMedium,
  Trash2,
  CircleCheck,
  CalendarX2,
  Sofa,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { resolveColor } from '../../types';
import base from './QuietBase.module.css';
import styles from './QuietComponents.module.css';

export const cx = (...names: (string | false | undefined | null)[]) =>
  names.filter(Boolean).join(' ');

/** A static state, for pictures: `hover`, `pressed`, `focus`, `disabled` (space-separated). */
export type SpecState = string;

/* ---------- buttons ---------- */

export interface QButtonProps {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: LucideIcon;
  /** a shortcut after the label, as "C" or "⌘↵" */
  keys?: string;
  /** an icon button: `icon` only, named by `label` */
  label?: string;
  state?: SpecState;
  children?: ReactNode;
}

/**
 * A button: a capsule. `default` is the control surface, `primary` the accent (one per view),
 * `ghost` no surface until pointed at, `danger` red text on the control surface.
 */
export function QButton({
  variant = 'default',
  size = 'md',
  icon: Icon,
  keys,
  label,
  state,
  children,
}: QButtonProps) {
  const iconOnly = !children && !!label;
  return (
    <button
      type="button"
      aria-label={iconOnly ? label : undefined}
      data-state={state}
      disabled={state?.includes('disabled')}
      className={cx(
        base.control,
        styles.button,
        styles[variant],
        size !== 'md' && styles[size],
        iconOnly && styles.iconOnly,
      )}
    >
      {Icon && <Icon size={size === 'sm' ? 12 : 14} strokeWidth={1.75} />}
      {children}
      {keys && <span className={styles.keys}>{keys}</span>}
    </button>
  );
}

/** A segmented control: a capsule track, the current segment a thumb on it. */
export function QSegmented({ options, value }: { options: string[]; value: string }) {
  return (
    <div className={styles.segmented} role="group">
      {options.map((o) => (
        <button key={o} type="button" className={styles.segment} aria-pressed={o === value}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** A field: a rectangle, as it holds text. */
export function QField({
  icon: Icon,
  placeholder,
  value,
  state,
  width = 240,
}: {
  icon?: LucideIcon;
  placeholder?: string;
  value?: string;
  state?: SpecState;
  width?: number;
}) {
  return (
    <label className={styles.field} data-state={state} style={{ width }}>
      {Icon && <Icon size={14} strokeWidth={1.75} />}
      <input placeholder={placeholder} defaultValue={value} />
    </label>
  );
}

/* ---------- menus ---------- */

export function QMenu({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div role="menu" className={cx(styles.overlay, styles.menu, className)}>
      {children}
    </div>
  );
}

export interface QMenuItemProps {
  icon?: LucideIcon | ReactNode;
  /** a shortcut, a submenu's chevron (`submenu`), or the current choice's check (`checked`) */
  keys?: string;
  submenu?: boolean;
  checked?: boolean;
  danger?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  children: ReactNode;
}

export function QMenuItem({
  icon,
  keys,
  submenu,
  checked,
  danger,
  highlighted,
  disabled,
  children,
}: QMenuItemProps) {
  // an icon component (Lucide's are forwardRef objects), or a node already drawn (a status glyph)
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  return (
    <div
      role="menuitem"
      aria-disabled={disabled || undefined}
      data-highlighted={highlighted ? '' : undefined}
      className={cx(styles.item, danger && styles.itemDanger, disabled && styles.itemDisabled)}
    >
      {Icon ? (
        <Icon size={16} strokeWidth={1.75} />
      ) : icon ? (
        <span className={styles.glyph}>{icon as ReactNode}</span>
      ) : null}
      <span className={styles.itemLabel}>{children}</span>
      {(keys || submenu || checked) && (
        <span className={styles.itemEnd}>
          {keys}
          {submenu && <ChevronRight size={14} strokeWidth={1.75} />}
          {checked && <Check size={14} strokeWidth={2} className={styles.check} />}
        </span>
      )}
    </div>
  );
}

export const QMenuLabel = ({ children }: { children: ReactNode }) => (
  <div className={styles.label}>{children}</div>
);
export const QMenuSeparator = () => <div role="separator" className={styles.separator} />;

/** The title bar's New menu. */
export function NewMenu({ highlighted = 0 }: { highlighted?: number }) {
  return (
    <QMenu>
      <QMenuItem icon={CircleCheck} keys="C" highlighted={highlighted === 0}>
        New task
      </QMenuItem>
      <QMenuItem icon={FileText} keys="N" highlighted={highlighted === 1}>
        New note
      </QMenuItem>
      <QMenuItem icon={Folder} keys="P">
        New project
      </QMenuItem>
      <QMenuSeparator />
      <QMenuItem icon={CalendarDays} keys="E">
        New event
      </QMenuItem>
    </QMenu>
  );
}

/** A task's menu (its row's right-click and its page's "…"), Status pointed at. */
export function TaskMenu({ highlight = 'Status' }: { highlight?: string }) {
  const item = (label: string) => highlight === label;
  return (
    <QMenu>
      <QMenuItem icon={CircleDashed} keys="S" submenu highlighted={item('Status')}>
        Status
      </QMenuItem>
      <QMenuItem icon={Flag} keys="P" submenu highlighted={item('Priority')}>
        Priority
      </QMenuItem>
      <QMenuItem icon={CalendarDays} keys="D" submenu>
        Due date
      </QMenuItem>
      <QMenuItem icon={FolderInput} keys="M" submenu>
        Move to project
      </QMenuItem>
      <QMenuItem icon={Link2} submenu>
        Link to
      </QMenuItem>
      <QMenuSeparator />
      <QMenuItem icon={Copy}>Copy as Markdown</QMenuItem>
      <QMenuItem icon={CopyPlus} keys="⌘D">
        Duplicate
      </QMenuItem>
      <QMenuSeparator />
      <QMenuItem icon={Trash2} keys="⌘⌫" danger highlighted={item('Move to trash')}>
        Move to trash
      </QMenuItem>
    </QMenu>
  );
}

/** The Status submenu: each status's own glyph (in its colour: it's state), the current checked. */
export function StatusSubmenu({ current = TaskStatus.NOT_STARTED }: { current?: TaskStatus }) {
  const options = [
    [TaskStatus.NOT_STARTED, 'Not started', '1'],
    [TaskStatus.IN_PROGRESS, 'In progress', '2'],
    [TaskStatus.COMPLETED, 'Completed', '3'],
    [TaskStatus.CANCELLED, 'Cancelled', ''],
  ] as const;
  return (
    <QMenu className={styles.submenu}>
      {options.map(([status, label, key], i) => (
        <QMenuItem
          key={status}
          icon={<StatusIcon status={status} size={16} />}
          keys={key || undefined}
          checked={status === current}
          highlighted={i === 1}
        >
          {label}
        </QMenuItem>
      ))}
    </QMenu>
  );
}

/* ---------- popovers ---------- */

export function QPopover({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div role="dialog" className={cx(styles.overlay, styles.popover, className)}>
      {children}
    </div>
  );
}

const PROJECTS = [
  { title: 'Auth Overhaul', color: 'blue' },
  { title: 'API Gateway v2', color: 'amber' },
  { title: 'ML Platform', color: 'pink' },
  { title: 'User Interface Revamp', color: 'indigo' },
  { title: 'AI Action Items', color: 'green' },
];

/** The project picker: a search, the projects with the current checked, then "New project". */
export function ProjectPicker({
  current = 'Auth Overhaul',
  query = '',
}: {
  current?: string;
  query?: string;
}) {
  const shown = PROJECTS.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <QPopover>
      <label className={styles.search}>
        <Search size={14} strokeWidth={1.75} />
        <input placeholder="Move to project…" defaultValue={query} />
      </label>
      <QMenuItem icon={<span className={styles.dot} style={{ background: 'transparent' }} />}>
        No project
      </QMenuItem>
      {shown.map((p, i) => (
        <QMenuItem
          key={p.title}
          icon={<span className={styles.dot} style={{ background: resolveColor(p.color) }} />}
          checked={p.title === current}
          highlighted={i === 1}
        >
          {p.title}
        </QMenuItem>
      ))}
      <QMenuSeparator />
      <QMenuItem icon={Plus}>New project</QMenuItem>
    </QPopover>
  );
}

/**
 * The due date picker: quick choices with the day they land on, then the month, today in the
 * accent and the chosen day filled with it.
 */
export function DuePicker() {
  // June 2026, as the stories' clock has it: today is Mon 22, the task is due Fri 26
  const lead = [31]; // the last of May, before Mon 1
  const days = Array.from({ length: 30 }, (_, i) => i + 1);
  const trail = [1, 2, 3, 4]; // Wed 1 to Sat 4 July
  return (
    <QPopover>
      <QMenuItem icon={SunMedium} keys="Mon" highlighted>
        Today
      </QMenuItem>
      <QMenuItem icon={ArrowRight} keys="Tue">
        Tomorrow
      </QMenuItem>
      <QMenuItem icon={Sofa} keys="Sat">
        This weekend
      </QMenuItem>
      <QMenuItem icon={CalendarDays} keys="Jun 29">
        Next week
      </QMenuItem>
      <QMenuItem icon={CalendarX2}>No due date</QMenuItem>
      <QMenuSeparator />
      <div className={styles.month}>
        <div className={styles.monthHeader}>
          June 2026
          <span style={{ flex: 1 }} />
          <QButton variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" />
          <QButton variant="ghost" size="sm" icon={ChevronRight} label="Next month" />
        </div>
        <div className={styles.days}>
          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
            <span key={d} className={styles.weekday}>
              {d}
            </span>
          ))}
          {lead.map((d) => (
            <button key={`l${d}`} type="button" className={cx(styles.day, styles.dayOutside)}>
              {d}
            </button>
          ))}
          {days.map((d) => (
            <button
              key={d}
              type="button"
              className={cx(
                styles.day,
                d === 22 && styles.dayToday,
                d === 26 && styles.daySelected,
              )}
            >
              {d}
            </button>
          ))}
          {trail.map((d) => (
            <button key={`t${d}`} type="button" className={cx(styles.day, styles.dayOutside)}>
              {d}
            </button>
          ))}
        </div>
      </div>
    </QPopover>
  );
}

/** A tooltip: the overlay at its smallest, with the action's keys. */
export function QTooltip({ children, keys }: { children: ReactNode; keys?: string }) {
  return (
    <div role="tooltip" className={cx(styles.overlay, styles.tooltip)}>
      {children}
      {keys && <span className={styles.keys}>{keys}</span>}
    </div>
  );
}
