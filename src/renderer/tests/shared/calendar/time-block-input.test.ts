import { describe, expect, it } from 'vitest';
import type { TaskId, TimeBlockId } from '@common/ids';
import { TaskStatus, type TimeBlock } from '@common/types';
import { toTimeBlockInput } from '@renderer/shared/lib/calendar';

// Time scheduled for a task as FullCalendar input (docs/calendar/fullcalendar-adapter.md,
// "Scheduled time").

const block: TimeBlock = {
  id: 'tbk_1' as TimeBlockId,
  taskId: 'tsk_refresh' as TaskId,
  startAt: new Date(2026, 5, 23, 10),
  endAt: new Date(2026, 5, 23, 12),
  task: {
    id: 'tsk_refresh' as TaskId,
    title: 'Refresh token rotation',
    status: TaskStatus.IN_PROGRESS,
  },
  createdAt: new Date(2026, 5, 1),
  updatedAt: new Date(2026, 5, 1),
};

describe('toTimeBlockInput', () => {
  it('draws the block on the time grid, titled and marked as its task, and never editable', () => {
    expect(toTimeBlockInput(block)).toEqual({
      id: 'tbk_1',
      title: 'Refresh token rotation',
      allDay: false,
      start: block.startAt,
      end: block.endAt,
      editable: false,
      extendedProps: {
        kind: 'task',
        status: TaskStatus.IN_PROGRESS,
        taskId: 'tsk_refresh',
        selectionId: 'tsk_refresh',
      },
    });
  });

  it('keeps its own id, so a task’s blocks and its due item are separate items', () => {
    const second = toTimeBlockInput({ ...block, id: 'tbk_2' as TimeBlockId });
    expect(second.id).not.toBe(toTimeBlockInput(block).id);
    expect(second.id).not.toBe(block.taskId);
  });
});
