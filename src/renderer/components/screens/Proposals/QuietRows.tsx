/**
 * A proposal, not the design system: the "Quiet" direction's task row and group, shared by the
 * pages that list tasks (Tasks, Home's section, a project's Tasks tab). Nothing in the app imports
 * it.
 */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Ellipsis,
  FileText,
  Plus,
  X,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { IconButton } from '../../ui/IconButton';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import { storyDay } from '../../lib/story-dates';
import type { TaskRowData } from '../../lists/TaskRow';
import base from './QuietBase.module.css';
import styles from './QuietTasks.module.css';
import { QCheckbox } from './QuietComponents';

export type RowState = 'hover' | 'selected' | 'focus';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

export function DueDate({ task }: { task: TaskRowData }) {
  const { formatListDate } = useFormat();
  if (!task.dueDate) return <span />;
  const today = storyDay(0);
  const open = task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED;
  const tone =
    open && task.dueDate < today ? styles.overdue : open && task.dueDate === today && styles.today;
  return <span className={cx(styles.date, tone)}>{formatListDate(task.dueDate)}</span>;
}

/** A pill: the control surface at 22px. */
export function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx(base.control, styles.pill, className)}>{children}</span>;
}

/**
 * One task on one quiet line: its status, then its title and, as pills, what it is and where it
 * sits (its source's key, its subtasks, its parent); its link and project at the end as pills,
 * then priority (only when it is high) and the date.
 *
 * A parent's subtask count is the pill that shows and hides its subtasks. A subtask shown under
 * its parent (`tree`) is indented one step, joined to it by a guide, and leaves out what it shares
 * with it: the parent pill and the project.
 */
export function QuietRow({
  task,
  state,
  showProject = true,
  tree,
  compact = false,
  expanded,
  onExpandedChange,
}: {
  task: TaskRowData;
  state?: RowState;
  showProject?: boolean;
  /** a subtask under its parent: `tee` when another follows it, `last` for the last */
  tree?: 'tee' | 'last';
  /** a row in a short list (Home's section): no link pill, so the title keeps its room */
  compact?: boolean;
  /** a parent's subtasks are shown under it (with `onExpandedChange`, the count toggles them) */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const { link, external, project, parentTask } = task;
  const progress = task.subtaskProgress;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <div
      role="listitem"
      className={cx(styles.row, done && styles.done, tree && styles.sub)}
      data-state={state}
      tabIndex={-1}
    >
      {tree && <span className={tree === 'last' ? styles.elbow : styles.tee} aria-hidden />}
      {expanded && <span className={styles.stem} aria-hidden />}
      <span className={styles.rowCheck}>
        <QCheckbox checked={state === 'selected'} />
      </span>
      <span className={styles.status}>
        <StatusIcon status={task.status} size={14} />
      </span>
      <span className={styles.main}>
        <span className={styles.rowTitle}>{task.title}</span>
        {external && (
          // only Linear syncs tasks today; another provider brings its own mark
          <Pill className={styles.source}>
            <ProviderLogo provider="linear" size={12} />
            {external.key}
          </Pill>
        )}
        {progress &&
          (onExpandedChange ? (
            <button
              type="button"
              className={cx(base.control, styles.pill, styles.toggle)}
              aria-expanded={expanded}
              aria-label={`${progress.completed} of ${progress.total} subtasks done; ${
                expanded ? 'hide' : 'show'
              } subtasks`}
              onClick={() => onExpandedChange(!expanded)}
            >
              <ProgressRing value={progress.completed} total={progress.total} size={12} />
              {progress.completed}/{progress.total}
              <Chevron size={12} strokeWidth={1.75} />
            </button>
          ) : (
            <Pill>
              <ProgressRing value={progress.completed} total={progress.total} size={12} />
              {progress.completed}/{progress.total}
            </Pill>
          ))}
        {parentTask && !tree && (
          <Pill>
            <CornerDownRight size={12} strokeWidth={1.75} />
            {parentTask.title}
          </Pill>
        )}
      </span>
      <span className={styles.side}>
        {link && !compact && (
          <Pill>
            {link.type === 'event' ? (
              <Calendar size={12} strokeWidth={1.75} style={{ color: resolveColor(link.color) }} />
            ) : (
              <FileText size={12} strokeWidth={1.75} />
            )}
            {link.title}
          </Pill>
        )}
        {showProject && project && (
          <Pill>
            <span
              className={styles.dot}
              style={{ background: resolveColor(project.color, 'blue') }}
            />
            {project.title}
          </Pill>
        )}
      </span>
      {task.priority === TaskPriority.HIGH ? (
        <PriorityIcon priority={task.priority} size={14} />
      ) : (
        <span />
      )}
      <DueDate task={task} />
    </div>
  );
}

/** A group: its heading (an inset, neutral band that sticks), then its rows. */
export function Group({
  glyph,
  label,
  count,
  addable = true,
  children,
}: {
  glyph: ReactNode;
  label: string;
  count: number;
  /** "+" at the band's end, to add a row to the group; not where the group is a date */
  addable?: boolean;
  children: ReactNode;
}) {
  return (
    <section>
      <div className={styles.group}>
        <ChevronDown size={14} strokeWidth={1.75} className={styles.chevron} />
        {glyph}
        {label}
        <span className={styles.groupCount}>{count}</span>
        <span className={styles.spacer} />
        {addable && <IconButton size="xs" tone="muted" icon={Plus} label={`Add to ${label}`} />}
      </div>
      <div role="list">{children}</div>
    </section>
  );
}

/**
 * The selection bar: a floating capsule of glass over the list's bottom edge, the count, then the
 * list's own actions with their keys. Every list that selects shows it (tasks, projects, notes).
 */
export function SelectionBar({
  count,
  actions,
}: {
  count: number;
  actions: { icon: LucideIcon; label: string; keys?: string }[];
}) {
  return (
    <div className={styles.floatBar} role="toolbar" aria-label="Selection">
      <span className={styles.floatCount}>{count} selected</span>
      {actions.map(({ icon: Icon, label, keys }) => (
        <button key={label} type="button" className={styles.floatAction}>
          <Icon size={14} strokeWidth={1.75} /> {label} {keys && <kbd>{keys}</kbd>}
        </button>
      ))}
      <IconButton size="sm" tone="muted" icon={Ellipsis} label="More" />
      <IconButton size="sm" tone="muted" icon={X} label="Clear selection" />
    </div>
  );
}
