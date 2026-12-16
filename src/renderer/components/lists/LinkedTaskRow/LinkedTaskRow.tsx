import { forwardRef, useState, type ComponentPropsWithoutRef } from 'react';
import { cn } from '../../lib/cn';
import { StatusIcon } from '../../entities/StatusIcon';
import { StatusMenu, type PickableStatus } from '../../entities/StatusMenu';
import type { Task, TaskStatus } from '@common/types';
import { useFormat } from '../../lib/format';
import { SourcePill } from '../../entities/SourcePill';
import {
  dueTone,
  isDetached,
  isSynced,
  NO_DATE_LABEL,
  providerOf,
  TASK_STATUS_LABELS,
} from '../../types';
import styles from './LinkedTaskRow.module.css';

/** The fields of core's `Task` the row reads. */
export type LinkedTaskRowData = Pick<Task, 'title' | 'status' | 'dueDate' | 'external'>;

export interface LinkedTaskRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /**
   * core's task as it is (a subtask, or a task linked to the note or event). Its status icon is a
   * button that opens the `StatusMenu`, and is controlled while `onStatusChange` is given; a synced
   * task's (its provider's status) is the icon alone.
   */
  task: LinkedTaskRowData;
  onStatusChange?: (status: PickableStatus) => void;
  /** opens the task: a click on the row, or Enter on its title (the button that opens it) */
  onOpen?: () => void;
  /** a static hover or focus, for pictures of the row */
  state?: 'hover' | 'focus';
}

/**
 * The compact 36px task row of a sheet's Subtasks and Linked tasks and a note's Linked tasks
 * panel: the status button (the icon alone for a synced task), the title, a synced task's key as
 * its `SourcePill` ("ENG-124"), then the due date ("Jun 24", always the date, coloured when due
 * today or overdue). No checkbox, and no other pills.
 *
 * With `onOpen`, the title is the button that opens the task, stretched over the whole row, so a
 * click anywhere on it (or Enter on the title) opens it; the status button sits beside the title,
 * above that stretch, never inside another control.
 */
export const LinkedTaskRow = forwardRef<HTMLDivElement, LinkedTaskRowProps>(function LinkedTaskRow(
  { task, onStatusChange, onOpen, state, className, ...props },
  ref,
) {
  const { now, formatListDate } = useFormat();
  // controlled when the owner listens for changes; otherwise the row keeps its own pick
  const [picked, setPicked] = useState<TaskStatus>(task.status);
  const shown = onStatusChange ? task.status : picked;
  return (
    <div
      ref={ref}
      data-state={state}
      data-openable={onOpen ? '' : undefined}
      className={cn(styles.row, className)}
      {...props}
    >
      {isSynced(task) ? (
        <span className={styles.status} data-readonly="">
          <StatusIcon status={shown} size={16} />
        </span>
      ) : (
        <StatusMenu
          status={shown}
          onStatusChange={(next) => {
            setPicked(next);
            onStatusChange?.(next);
          }}
          trigger={
            <button
              type="button"
              className={styles.status}
              aria-label={`Status: ${TASK_STATUS_LABELS[shown]}`}
            >
              <StatusIcon status={shown} size={16} />
            </button>
          }
        />
      )}
      {onOpen ? (
        <button type="button" className={cn(styles.title, styles.open)} onClick={onOpen}>
          {task.title}
        </button>
      ) : (
        <span className={styles.title}>{task.title}</span>
      )}
      {task.external?.key && (
        <SourcePill
          size="sm"
          className={styles.key}
          provider={providerOf(task.external)}
          detached={isDetached(task)}
        >
          {task.external.key}
        </SourcePill>
      )}
      <span
        className={styles.date}
        data-tone={task.dueDate ? dueTone(shown, task.dueDate, now) : undefined}
      >
        {task.dueDate ? formatListDate(task.dueDate) : NO_DATE_LABEL}
      </span>
    </div>
  );
});
