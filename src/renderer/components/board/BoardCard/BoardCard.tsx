import { forwardRef, useId, type MouseEvent } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { cva } from 'class-variance-authority';
import { Badge } from '../../ui/Badge';
import { EntityPill, type OpenableEntity } from '../../entities/EntityPill';
import { linkTarget, PillHoverCard, subtasksTarget } from '../../entities/EntityHoverCard';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import { SourcePill } from '../../entities/SourcePill';
import { LinkState, TaskStatus, type TaskListItem } from '@common/types';
import { SetDueDateButton } from '../../entities/SetDueDateButton';
import { useFormat } from '../../lib/format';
import { isFromNestedControl } from '../../lib/nested-control';
import { useShiftClick } from '../../lib/selection';
import { Checkbox } from '../../ui/Checkbox';
import { dueTone, isClosed, isDetached, providerOf } from '../../types';
import styles from './BoardCard.module.css';

/**
 * The fields of core's `TaskListItem` a board card reads; pass the row as it is. `parentTask` may
 * be left out, as on a task row's data, for a top-level task.
 */
export type BoardCardData = Pick<
  TaskListItem,
  | 'id'
  | 'title'
  | 'status'
  | 'priority'
  | 'dueDate'
  | 'subtaskProgress'
  | 'project'
  | 'link'
  | 'external'
> &
  Partial<Pick<TaskListItem, 'parentTask'>>;

export const boardCardVariants = cva(styles.card, {
  variants: { completed: { true: styles.completed } },
});

export interface BoardCardProps extends Omit<useRender.ComponentProps<'div'>, 'onSelect'> {
  /** core's task as it is: a `TaskListItem` */
  task: BoardCardData;
  /** draw a state without the pointer or keyboard, for static pictures */
  state?: 'hover' | 'focus';
  /** the card is selected: the accent's tint and edge, its checkbox ticked */
  selected?: boolean;
  /**
   * the task is open in the sheet beside the board: lifted off its lane (`shadow-lift`, up 1px), as
   * the calendar lifts its clicked item, rather than ringed
   */
  open?: boolean;
  /** something on the board is selected: every card shows its checkbox */
  selecting?: boolean;
  /**
   * toggles the card's selection (its checkbox, at its top right); `range` when Shift was held.
   * Without it there is no checkbox
   */
  onSelect?: (range: boolean) => void;
  /**
   * the card in the hand while it is dragged (dnd-kit's drag overlay draws it): it grows 2%, tilts
   * 1.5° and takes the floating shadow
   */
  lifted?: boolean;
  /** the card's own place while it is dragged: a faint copy, at 35% */
  placeholder?: boolean;
  /**
   * sets a due date on a task without one: the meta line shows "Set due date" at its end while
   * the card is pointed at or focused. Left out (or for a closed or synced task), nothing shows.
   */
  onDueDateChange?: (date: Date) => void;
  /**
   * shows the task's project pill (the default). A board of one project's tasks (that project's
   * page) passes `false`: the pill would say the same thing on every card.
   */
  showProject?: boolean;
  /**
   * opens what a pill points at, given its summary: a subtask's parent, the linked event or note,
   * the project. Left
   * out, a click on those pills does nothing (and still doesn't open the task).
   */
  onOpenEntity?: (entity: OpenableEntity) => void;
}

/**
 * A task on the board, drawn from core's `TaskListItem`: the task row folded into a rectangle a
 * step above its lane. The title (up to three lines), the selection checkbox at its top right; then
 * its relations as the pills a task row uses (the key, a subtask's parent, its subtasks, the linked
 * event or note, the project); then the priority and the due date ("Jul 1", coloured when due today
 * or overdue). Focusable, so it opens on Enter as well as on click.
 */
export const BoardCard = forwardRef<HTMLDivElement, BoardCardProps>(function BoardCard(
  {
    task,
    state,
    selected = false,
    open = false,
    selecting,
    onSelect,
    lifted,
    placeholder,
    render,
    onClick,
    onDueDateChange,
    onOpenEntity,
    showProject = true,
    ...props
  },
  ref,
) {
  const { now, formatListDate } = useFormat();
  const shiftClick = useShiftClick();
  const titleId = useId();
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const { external, parentTask: parent, subtaskProgress: subtasks, link, project } = task;
  const pills = [
    external?.key && (
      <PillHoverCard key="source" target={{ type: 'source', title: task.title, external }}>
        <SourcePill size="sm" provider={providerOf(external)} detached={isDetached(task)}>
          {external.key}
        </SourcePill>
      </PillHoverCard>
    ),
    // a subtask's card says where it belongs, as its row does: its parent may be in another column
    parent && (
      <PillHoverCard key="parent" target={{ type: 'task', ...parent }}>
        <EntityPill
          size="sm"
          entity={{ type: 'parent', ...parent }}
          onClick={onOpenEntity && (() => onOpenEntity(parent))}
        />
      </PillHoverCard>
    ),
    subtasks && (
      <PillHoverCard key="subtasks" target={subtasksTarget(task.id, subtasks)}>
        <Badge
          muted
          icon={<ProgressRing value={subtasks.completed} total={subtasks.total} size={12} />}
        >
          {subtasks.completed}/{subtasks.total}
        </Badge>
      </PillHoverCard>
    ),
    link && (
      <PillHoverCard key="link" target={linkTarget(link)}>
        <EntityPill size="sm" entity={link} onClick={onOpenEntity && (() => onOpenEntity(link))} />
      </PillHoverCard>
    ),
    showProject && project && (
      <PillHoverCard key="project" target={{ type: 'project', ...project }}>
        <EntityPill
          size="sm"
          entity={{ type: 'project', ...project }}
          onClick={onOpenEntity && (() => onOpenEntity(project))}
        />
      </PillHoverCard>
    ),
  ].filter(Boolean);
  // an undated open task the page can date: "Set due date" at the end of the meta line
  const settable =
    onDueDateChange !== undefined && !isClosed(task.status) && external?.state !== LinkState.SYNCED;

  // one cell holding the whole card, as a grid's row needs a cell; it fills the card and is the
  // flex column that lays out its parts
  const children = (
    <div role="gridcell" className={styles.cell}>
      <div id={titleId} className={styles.title}>
        {task.title}
      </div>
      {onSelect && (
        <Checkbox
          className={styles.check}
          checked={selected}
          onPointerDown={shiftClick.onPointerDown}
          onCheckedChange={(_, details) => onSelect(shiftClick.range(details.event))}
          tabIndex={-1}
          aria-label={`Select ${task.title}`}
        />
      )}
      {pills.length > 0 && <div className={styles.pills}>{pills}</div>}
      {/* the priority, then the date */}
      <div className={styles.meta}>
        <PriorityIcon priority={task.priority} size={14} />
        {task.dueDate ? (
          <span className={styles.date} data-tone={dueTone(task.status, task.dueDate, now)}>
            {formatListDate(task.dueDate)}
          </span>
        ) : (
          settable &&
          onDueDateChange && (
            <SetDueDateButton className={styles.setDue} onDueDateChange={onDueDateChange} />
          )
        )}
      </div>
    </div>
  );

  return useRender({
    ref,
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: boardCardVariants({ completed: done }),
        // a row of its column's grid, named by its title; selected or not while the board selects
        role: 'row',
        'aria-labelledby': titleId,
        tabIndex: 0,
        children,
        onClick: (event: MouseEvent<HTMLDivElement>) => {
          if (!isFromNestedControl(event)) onClick?.(event);
        },
        ...({
          'data-state': state,
          'data-completed': done ? '' : undefined,
          'data-selected': selected ? '' : undefined,
          'data-open': open ? '' : undefined,
          'data-selecting': selecting ? '' : undefined,
          'data-lifted': lifted ? '' : undefined,
          'data-placeholder': placeholder ? '' : undefined,
          'aria-selected': onSelect ? selected : undefined,
        } as object),
      },
      props,
    ),
  });
});
