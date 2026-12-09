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
  Minus,
  X,
  CircleAlert,
  LoaderCircle,
  Video,
  Users,
  Maximize2,
  Star,
  Ellipsis,
} from 'lucide-react';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { TaskPriority } from '@common/types';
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

/* ---------- checkboxes, radios and switches ---------- */

/** A checkbox: 16px, 4px corners; checked or mixed is the accent. */
export function QCheckbox({
  checked = false,
  state,
  label,
}: {
  checked?: boolean | 'mixed';
  state?: SpecState;
  label?: ReactNode;
}) {
  const box = (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked === 'mixed' ? 'mixed' : checked}
      data-state={state}
      className={styles.checkbox}
    >
      {checked === true && <Check size={12} strokeWidth={3} />}
      {checked === 'mixed' && <Minus size={12} strokeWidth={3} />}
    </button>
  );
  return label ? (
    <span className={styles.choice}>
      {box}
      {label}
    </span>
  ) : (
    box
  );
}

/** A radio: a checkbox's round twin, its dot in on-accent. */
export function QRadio({ checked = false, label }: { checked?: boolean; label: ReactNode }) {
  return (
    <span className={styles.choice}>
      <button
        type="button"
        role="radio"
        aria-checked={checked}
        className={cx(styles.checkbox, styles.radio)}
      >
        {checked && <span />}
      </button>
      {label}
    </span>
  );
}

/** A switch: a 28 × 16 capsule, the accent when on. */
export function QSwitch({ on = false, state }: { on?: boolean; state?: SpecState }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-state={state}
      className={styles.switch}
    />
  );
}

/** A setting's row: its label and hint, the switch at the end. */
export function QSetting({ label, hint, on }: { label: string; hint?: string; on?: boolean }) {
  return (
    <div className={styles.setting}>
      <span className={styles.settingText}>
        {label}
        {hint && <span className={styles.settingHint}>{hint}</span>}
      </span>
      <QSwitch on={on} />
    </div>
  );
}

/* ---------- dialogs ---------- */

/**
 * The confirmation before something that can't be undone (a reversible action, as moving to Trash,
 * gets Undo in a toast instead): what happens, what happens to what's linked; Cancel, then the
 * action, tinted red, never solid.
 */
export function ConfirmDialog({ count = 3 }: { count?: number }) {
  return (
    <div role="alertdialog" className={styles.dialog}>
      <div className={styles.dialogText}>
        <h2 className={styles.dialogTitle}>Delete {count} tasks forever?</h2>
        <p className={styles.dialogBody}>
          They and their subtasks are removed from this workspace for good. Notes and events they
          link to stay. This can&apos;t be undone.
        </p>
      </div>
      <div className={styles.dialogActions}>
        <span style={{ flex: 1 }} />
        <QButton>Cancel</QButton>
        <span className={styles.dangerFilled} style={{ display: 'contents' }}>
          <QButton variant="danger" icon={Trash2} keys="↵">
            Delete forever
          </QButton>
        </span>
      </div>
    </div>
  );
}

/** A property pill in a dialog: set (its value) or not yet (its name, in the secondary grey). */
function PropPill({
  icon,
  children,
  empty,
}: {
  icon: ReactNode;
  children: ReactNode;
  empty?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx(base.control, styles.propPill, empty && styles.propPillEmpty)}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * The create dialog: the title as a large borderless field, a quiet description, the properties
 * as pills; "Create more" (a switch) at the start of the last row, Cancel and the primary at its
 * end.
 */
export function CreateTaskDialog() {
  return (
    <div role="dialog" className={cx(styles.dialog, styles.dialogWide)}>
      <input className={styles.bigField} defaultValue="Rotate signing keys" />
      <textarea className={styles.quietField} placeholder="Add description…" />
      <div className={styles.pills}>
        <PropPill icon={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
          Not started
        </PropPill>
        <PropPill icon={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>High</PropPill>
        <PropPill icon={<CalendarDays size={12} strokeWidth={1.75} />}>Fri, Jun 26</PropPill>
        <PropPill
          icon={
            <span className={styles.dot} style={{ background: resolveColor('blue'), margin: 0 }} />
          }
        >
          Auth Overhaul
        </PropPill>
        <PropPill icon={<Link2 size={12} strokeWidth={1.75} />} empty>
          Link
        </PropPill>
      </div>
      <div className={styles.dialogActions}>
        <span className={styles.choice}>
          <QSwitch />
          <span className={styles.settingHint}>Create more</span>
        </span>
        <span style={{ flex: 1 }} />
        <QButton>Cancel</QButton>
        <QButton variant="primary" keys="⌘↵">
          Create task
        </QButton>
      </div>
    </div>
  );
}

/* ---------- hover cards ---------- */

/**
 * A task's hover card (pointing at a parent or linked task's pill): its status and title, where it
 * sits, the start of its description, then its subtasks; "Open" is the click on the pill.
 */
export function TaskHoverCard() {
  return (
    <div role="dialog" className={cx(styles.overlay, styles.hoverCard)}>
      <div className={styles.cardHead}>
        <StatusIcon status={TaskStatus.IN_PROGRESS} size={16} />
        <span className={styles.cardTitle}>Implement OAuth2 PKCE flow</span>
      </div>
      <div className={styles.cardMeta}>
        <span className={cx(base.control, styles.propPill)}>
          <ProviderLogo provider="linear" size={12} />
          ENG-124
        </span>
        <span className={cx(base.control, styles.propPill)}>
          <span className={styles.dot} style={{ background: resolveColor('blue'), margin: 0 }} />
          Auth Overhaul
        </span>
        <span className={cx(base.control, styles.propPill)}>
          <CalendarDays size={12} strokeWidth={1.75} />
          Jun 24
        </span>
      </div>
      <p className={styles.cardText} style={{ margin: 0 }}>
        Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
        Use an S256 challenge and a 96-character code verifier.
      </p>
      <div className={styles.cardFoot}>
        <ProgressRing value={3} total={4} size={12} />3 of 4 subtasks done
      </div>
    </div>
  );
}

/** An event's hover card: its calendar's colour, when, who; Join while it's on or about to be. */
export function EventHoverCard() {
  return (
    <div role="dialog" className={cx(styles.overlay, styles.hoverCard)}>
      <div className={styles.cardHead}>
        <span className={styles.bar} style={{ background: resolveColor('green') }} />
        <span className={styles.cardTitle}>Mitchell / Jesse 1:1</span>
      </div>
      <div className={styles.cardMeta} style={{ color: 'var(--muted-foreground)' }}>
        Today, 10:30 – 11:00 AM · In 42m
      </div>
      <div className={styles.cardFoot}>
        <Users size={12} strokeWidth={1.75} />2 people · Work calendar
        <span style={{ flex: 1 }} />
        <QButton size="sm" icon={Video}>
          Join
        </QButton>
      </div>
    </div>
  );
}

/* ---------- toasts ---------- */

export function QToast({
  kind = 'done',
  children,
  action,
  keys,
}: {
  kind?: 'done' | 'failed' | 'working';
  children: ReactNode;
  action?: string;
  keys?: string;
}) {
  const Icon = kind === 'done' ? CircleCheck : kind === 'failed' ? CircleAlert : LoaderCircle;
  return (
    <div role="status" className={cx(styles.overlay, styles.toast)}>
      <Icon
        size={16}
        strokeWidth={1.75}
        className={kind === 'done' ? styles.ok : kind === 'failed' ? styles.bad : styles.spin}
      />
      <span className={styles.toastText}>{children}</span>
      {action && (
        <QButton size="sm" keys={keys}>
          {action}
        </QButton>
      )}
      <QButton variant="ghost" size="sm" icon={X} label="Dismiss" />
    </div>
  );
}

/* ---------- sheets ---------- */

/** A property's row in a sheet: its name, then its value (a row that opens its picker). */
function Prop({ label, children, empty }: { label: string; children: ReactNode; empty?: boolean }) {
  return (
    <>
      <dt className={styles.propLabel}>{label}</dt>
      <dd className={styles.propCell}>
        <button type="button" className={cx(styles.propValue, empty && styles.propEmpty)}>
          {children}
        </button>
      </dd>
    </>
  );
}

const SUBTASKS = [
  [TaskStatus.COMPLETED, 'Generate code verifier', 'Jun 16'],
  [TaskStatus.COMPLETED, 'S256 challenge', 'Jun 17'],
  [TaskStatus.COMPLETED, 'Token exchange endpoint', 'Jun 19'],
  [TaskStatus.NOT_STARTED, 'Mobile fallback', 'Jun 24'],
] as const;

/**
 * A task's sheet (`sheets/TaskSheet`): a second panel docked beside the page. Its header holds the
 * task's source and the sheet's actions; then the title, the properties as rows (a name, then a
 * value that opens its picker), the description, the subtasks and the task's note.
 */
export function TaskSheet() {
  return (
    <div className={styles.sheetCard}>
      <div className={styles.sheetHeader}>
        <span className={cx(base.control, styles.propPill)}>
          <ProviderLogo provider="linear" size={12} />
          ENG-124
        </span>
        <span style={{ flex: 1 }} />
        <QButton variant="ghost" icon={Maximize2} label="Open as page" />
        <QButton variant="ghost" icon={Star} label="Favorite" />
        <QButton variant="ghost" icon={Ellipsis} label="More" />
        <QButton variant="ghost" icon={X} label="Close" />
      </div>
      <div className={styles.sheetBody}>
        <h2 className={styles.sheetTitle}>Implement OAuth2 PKCE flow</h2>
        <dl className={styles.props}>
          <Prop label="Status">
            <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
            In progress
          </Prop>
          <Prop label="Priority">
            <PriorityIcon priority={TaskPriority.HIGH} size={14} />
            High
          </Prop>
          <Prop label="Due date">
            <CalendarDays size={14} strokeWidth={1.75} />
            Wed, Jun 24
          </Prop>
          <Prop label="Project">
            <span
              className={styles.dot}
              style={{ background: resolveColor('blue'), margin: '0 3px' }}
            />
            Auth Overhaul
          </Prop>
          <Prop label="Event">
            <CalendarDays size={14} strokeWidth={1.75} style={{ color: resolveColor('green') }} />
            Mitchell / Jesse 1:1
          </Prop>
          <Prop label="Start date" empty>
            <Plus size={14} strokeWidth={1.75} />
            Add start date
          </Prop>
        </dl>
        <p className={styles.sheetText}>
          Replace the implicit-flow handoff with PKCE for every first-party client, on web and
          mobile. Use an S256 challenge, a 96-character code verifier and a 10-minute lifetime for
          authorization codes.
        </p>
        <section className={styles.sheetSection}>
          <div className={styles.sheetSectionHead}>
            Subtasks
            <span className={styles.sheetCount}>
              <ProgressRing value={3} total={4} size={12} />
              3/4
            </span>
            <span style={{ flex: 1 }} />
            <QButton variant="ghost" size="sm" icon={Plus} label="Add subtask" />
          </div>
          {SUBTASKS.map(([status, title, due]) => (
            <div
              key={title}
              className={cx(styles.subRow, status === TaskStatus.COMPLETED && styles.subDone)}
            >
              <StatusIcon status={status} size={14} />
              <span className={styles.subTitle}>{title}</span>
              <span className={styles.subDate}>{due}</span>
            </div>
          ))}
        </section>
        <section className={styles.sheetSection}>
          <div className={styles.sheetSectionHead}>Task note</div>
          <div className={styles.noteRow}>
            <FileText size={14} strokeWidth={1.75} />
            <span className={styles.subTitle}>Implement OAuth2 PKCE flow</span>
            <span className={styles.subDate}>Edited 2h ago</span>
          </div>
        </section>
      </div>
    </div>
  );
}

/* ---------- the command palette ---------- */

function PaletteItem({
  icon,
  title,
  context,
  end,
  highlighted,
}: {
  icon: ReactNode;
  title: ReactNode;
  context?: string;
  end?: string;
  highlighted?: boolean;
}) {
  return (
    <div
      role="option"
      aria-selected={highlighted || undefined}
      data-highlighted={highlighted ? '' : undefined}
      className={cx(styles.item, styles.paletteItem)}
    >
      <span className={styles.glyph}>{icon}</span>
      <span className={styles.paletteTitle}>{title}</span>
      {context && <span className={styles.paletteContext}>{context}</span>}
      {end && <span className={styles.itemEnd}>{end}</span>}
    </div>
  );
}

const SCOPES = ['All', 'Tasks', 'Notes', 'Projects', 'Events'];

/**
 * ⌘K (`ui/Command`, the search dialog): the search first, as a picker's is; the scopes as plain
 * words, the current one on the control surface; results grouped by kind, the match in the title
 * colour; what can be done with the query last; the keys at the foot.
 */
export function CommandPalette() {
  const hit = (before: string, match: string, after: string) => (
    <>
      {before}
      <mark className={styles.match}>{match}</mark>
      {after}
    </>
  );
  return (
    <div role="dialog" aria-label="Search" className={styles.palette}>
      <label className={styles.paletteField}>
        <Search size={16} strokeWidth={1.75} />
        <input defaultValue="pkce" placeholder="Search or run a command…" />
        <span className={styles.keyHint}>Esc</span>
      </label>
      <div className={styles.paletteScopes} role="group" aria-label="Show">
        {SCOPES.map((scope, i) => (
          <button
            key={scope}
            type="button"
            aria-pressed={i === 0}
            className={cx(styles.scope, i === 0 && base.control)}
          >
            {scope}
          </button>
        ))}
      </div>
      <div className={styles.paletteResults}>
        <QMenuLabel>Tasks</QMenuLabel>
        <PaletteItem
          highlighted
          icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={16} />}
          title={hit('Implement OAuth2 ', 'PKCE', ' flow')}
          context="Auth Overhaul"
          end="ENG-124"
        />
        <PaletteItem
          icon={<StatusIcon status={TaskStatus.NOT_STARTED} size={16} />}
          title={hit('Write ', 'PKCE', ' migration guide')}
          context="Auth Overhaul"
          end="Jun 22"
        />
        <QMenuLabel>Notes</QMenuLabel>
        <PaletteItem
          icon={<FileText size={16} strokeWidth={1.75} />}
          title={hit('', 'PKCE', ' design notes')}
          context="Auth Overhaul"
          end="2h ago"
        />
        <PaletteItem
          icon={<FileText size={16} strokeWidth={1.75} />}
          title={hit('Auth provider eval matrix', '', '')}
          context="mentions PKCE"
          end="Jun 12"
        />
        <QMenuLabel>Actions</QMenuLabel>
        <PaletteItem
          icon={<Plus size={16} strokeWidth={1.75} />}
          title="Create task “pkce”"
          end="⌘↵"
        />
        <PaletteItem icon={<FileText size={16} strokeWidth={1.75} />} title="Create note “pkce”" />
      </div>
      <div className={styles.paletteFoot}>
        <span>
          <b>↑↓</b> Move
        </span>
        <span>
          <b>↵</b> Open
        </span>
        <span>
          <b>⇧↵</b> Open beside
        </span>
        <span style={{ flex: 1 }} />
        <span>
          <b>Tab</b> Next scope
        </span>
      </div>
    </div>
  );
}
