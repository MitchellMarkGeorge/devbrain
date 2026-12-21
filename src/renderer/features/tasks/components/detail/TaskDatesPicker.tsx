import { useCallback, useState, type KeyboardEvent, type ReactElement } from 'react';
import { fromDateString } from '@common/dates';
import type { DateString, Task } from '@common/types';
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

/** The ends a range picker changed: left out, that date is as it was; null, it was cleared. */
export interface DatesChange {
  start?: Date | null;
  due?: Date | null;
}

interface DatesPopoverProps {
  /** the end the picker opens on: the date that was clicked */
  end: DateRangeEnd;
  /** what opens it: a pill */
  trigger: ReactElement;
  /** opens as it mounts: a date just added from "+ Add" */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** the picker with one month (`DateRangePicker`'s `compact`): a sheet, which two are wider than */
  compact?: boolean;
}

/**
 * A start and a due date in one range picker (`DateRangePicker`), for whatever has both (a task, a
 * project). It opens on the end that was clicked (`end`), with the saved range on its band.
 *
 * - A day clicked sets the end being set, then moves on to the due date; a day past the other end
 *   clears that end, so the range never runs backwards. A quick range sets both.
 * - Nothing is saved until Apply (or ↵): `onSave` gets the ends that changed. Cancel, Esc and a
 *   click outside leave the dates as they were. Clear removes both.
 */
export function DatesPopover({
  startDate,
  dueDate,
  onSave,
  end,
  trigger,
  defaultOpen = false,
  onOpenChange,
  compact = false,
}: DatesPopoverProps & {
  startDate: DateString | null;
  dueDate: DateString | null;
  onSave: (change: DatesChange) => void;
}) {
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  // one month is a sheet's: the picker keeps inside the sheet its pill is in, shifting along the
  // pill to fit, where the window alone would let it reach over the page
  const [sheet, setSheet] = useState<Element | null>(null);
  const findSheet = useCallback(
    (pill: Element | null) => setSheet(pill?.closest('[data-sheet]') ?? null),
    [],
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger ref={compact ? findSheet : undefined} render={trigger} />
      <PopoverContent
        size="auto"
        align="end"
        collisionBoundary={sheet ?? undefined}
        aria-label="Start and due dates"
      >
        {/* mounted as it opens, so each opening starts from the saved dates */}
        <DatesEditor
          startDate={startDate}
          dueDate={dueDate}
          onSave={onSave}
          end={end}
          compact={compact}
          onDone={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * A task's start and due dates in the range picker (`DatesPopover`): the task page's dates, in its
 * rail and where the page is narrow. Apply writes the ends that changed.
 */
export function TaskDatesPopover({
  task,
  actions,
  ...props
}: DatesPopoverProps & { task: DatedTask; actions: TaskActions }) {
  return (
    <DatesPopover
      startDate={task.startDate}
      dueDate={task.dueDate}
      onSave={(change) => {
        if (change.start !== undefined) actions.setStartDate(task, change.start);
        if (change.due !== undefined) actions.setDueDate([task], change.due);
      }}
      {...props}
    />
  );
}

function DatesEditor({
  startDate,
  dueDate,
  onSave,
  end,
  compact,
  onDone,
}: {
  startDate: DateString | null;
  dueDate: DateString | null;
  onSave: (change: DatesChange) => void;
  end: DateRangeEnd;
  compact?: boolean;
  onDone: () => void;
}) {
  const { now } = useFormat();
  const saved: DateRangeValue = {
    from: startDate ? fromDateString(startDate) : undefined,
    to: dueDate ? fromDateString(dueDate) : undefined,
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
    const change: DatesChange = {};
    if (!sameDay(next.from, saved.from)) change.start = next.from ?? null;
    if (!sameDay(next.to, saved.to)) change.due = next.to ?? null;
    if (change.start !== undefined || change.due !== undefined) onSave(change);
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
        compact={compact}
        onClear={saved.from || saved.to ? () => apply({ from: undefined }) : undefined}
        // one month is 260px wide: its foot has room for the count, Clear and Apply; Esc cancels
        onCancel={compact ? undefined : onDone}
        onApply={() => apply(range)}
      />
    </div>
  );
}
