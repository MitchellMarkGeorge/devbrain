import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { fromDateString } from '@common/dates';
import type { Task } from '@common/types';
import {
  DateRangePicker,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormat,
  type DateRangeEnd,
  type DateRangeValue,
} from '@renderer/components';
import type { TaskActions } from '../../hooks/use-task-actions';

type DatedTask = Pick<Task, 'id' | 'title' | 'startDate' | 'dueDate' | 'external'>;

const sameDay = (a: Date | undefined, b: Date | undefined) =>
  a?.toDateString() === b?.toDateString();

/**
 * A task's start and due dates in one range picker (`DateRangePicker`), opened from either date:
 * the task page's Start and Due rows, and the dates pill where the page is narrow. It opens on the
 * end that was clicked (`end`), with the task's range on its band.
 *
 * - A day clicked sets the end being set, then moves on to the due date; a day past the other end
 *   clears that end, so the range never runs backwards. A quick range sets both.
 * - Nothing is saved until Apply (or ↵): it writes the ends that changed. Cancel, Esc and a click
 *   outside leave the task as it was. Clear removes both dates.
 */
export function TaskDatesPopover({
  task,
  actions,
  end,
  trigger,
  defaultOpen = false,
  onOpenChange,
}: {
  task: DatedTask;
  actions: TaskActions;
  /** the end the picker opens on: the date that was clicked */
  end: DateRangeEnd;
  /** what opens it: a pill */
  trigger: ReactElement;
  /** opens as it mounts: a date just added from "+ Add" */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent size="auto" align="end" aria-label="Start and due dates">
        {/* mounted as it opens, so each opening starts from the task's dates */}
        <TaskDatesEditor task={task} actions={actions} end={end} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function TaskDatesEditor({
  task,
  actions,
  end,
  onDone,
}: {
  task: DatedTask;
  actions: TaskActions;
  end: DateRangeEnd;
  onDone: () => void;
}) {
  const { now } = useFormat();
  const saved: DateRangeValue = {
    from: task.startDate ? fromDateString(task.startDate) : undefined,
    to: task.dueDate ? fromDateString(task.dueDate) : undefined,
  };
  const [range, setRange] = useState<DateRangeValue>(saved);
  const [active, setActive] = useState<DateRangeEnd>(end);

  const pick = (next: DateRangeValue | undefined, day?: Date) => {
    // a quick range: both ends at once
    if (!day) {
      setRange(next ?? { from: undefined });
      return;
    }
    if (active === 'start') {
      setRange({ from: day, to: range.to && range.to < day ? undefined : range.to });
      setActive('due');
    } else {
      setRange({ from: range.from && range.from > day ? undefined : range.from, to: day });
    }
  };

  const apply = (next: DateRangeValue) => {
    if (!sameDay(next.from, saved.from)) actions.setStartDate(task, next.from ?? null);
    if (!sameDay(next.to, saved.to)) actions.setDueDate([task], next.to ?? null);
    onDone();
  };

  // ↵ applies, as Apply's key says, except on a button, where it presses that button (a day, a
  // quick range)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    apply(range);
  };

  return (
    <div onKeyDown={onKeyDown}>
      <DateRangePicker
        value={range}
        onChange={pick}
        active={active}
        onActiveChange={setActive}
        today={now}
        onClear={saved.from || saved.to ? () => apply({ from: undefined }) : undefined}
        onCancel={onDone}
        onApply={() => apply(range)}
      />
    </div>
  );
}
