import { TaskId } from '@common/ids';
import { tasks } from '@main/db/schema/tasks';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { and, asc, count, gt, inArray, isNull, ne, SQL, sql } from 'drizzle-orm';
import type { Db } from '../shared/db';
import { withExternalRefs } from '../integrations/refs';
import {
  eventLinkSummaries,
  noteSummaries,
  projectSummaries,
  taskSummaries,
  uniqueIds,
} from '../shared/summaries';
import {
  ScheduledSummary,
  SubtaskListItem,
  Task,
  TaskLinkSummary,
  TaskListItem,
  TaskStatus,
} from '@common/types';

// counts the rows matching `predicate`; count(<boolean>) would count every row
const countWhere = (predicate: SQL) =>
  sql<number>`coalesce(sum(case when ${predicate} then 1 else 0 end), 0)`;

/**
 * Adds everything a task row in the task list shows beside its own fields: its provider ref
 * (`external`, from withExternalRefs), its subtask progress, its parent, its project, its link and
 * the time scheduled for it next, as of `now`. One
 * query per kind for the whole page, never one per row. Archived parents, subtasks, projects and
 * notes are left out, as every list leaves them out.
 */
export function withListDetails(db: Db, rows: Task[], now: Date): TaskListItem[] {
  const parents = taskSummaries(db, uniqueIds(rows.map((row) => row.parentTaskId)));
  return withSubtaskListDetails(db, rows, now).map((row) => ({
    ...row,
    parentTask: (row.parentTaskId && parents.get(row.parentTaskId)) || null,
  }));
}

/**
 * The same, for a task's subtask list: everything but the parent, which is the task being viewed.
 */
export function withSubtaskListDetails(db: Db, rows: Task[], now: Date): SubtaskListItem[] {
  if (rows.length === 0) return [];

  const progress = new Map(
    db
      .select({
        parentTaskId: tasks.parentTaskId,
        completed: countWhere(sql`${tasks.status} = ${TaskStatus.COMPLETED}`),
        total: count(),
      })
      .from(tasks)
      .where(
        and(
          inArray(
            tasks.parentTaskId,
            rows.map((row) => row.id),
          ),
          isNull(tasks.archivedAt),
          // cancelled subtasks are left out so they do not dilute progress, as in project stats.
          // A task whose subtasks are all cancelled gets no group, so its progress is null
          ne(tasks.status, TaskStatus.CANCELLED),
        ),
      )
      .groupBy(tasks.parentTaskId)
      .all()
      .map(({ parentTaskId, ...counts }) => [parentTaskId as TaskId, counts]),
  );
  const scheduled = scheduledSummaries(
    db,
    rows.map((row) => row.id),
    now,
  );
  const projects = projectSummaries(db, uniqueIds(rows.map((row) => row.projectId)));
  const eventOf = eventLinkSummaries(db, rows);
  const notes = noteSummaries(db, uniqueIds(rows.map((row) => row.linkedNoteId)));

  return withExternalRefs(db, rows).map((row) => {
    let link: TaskLinkSummary | null = null;
    const event = eventOf(row);
    const note = row.linkedNoteId && notes.get(row.linkedNoteId);
    if (event) link = { type: 'event', ...event };
    else if (note) link = { type: 'note', ...note };
    return {
      ...row,
      subtaskProgress: progress.get(row.id) ?? null,
      project: (row.projectId && projects.get(row.projectId)) || null,
      link,
      scheduled: scheduled.get(row.id) ?? null,
    };
  });
}

/**
 * For each of `ids` with time scheduled that has not ended by `now`: the stretch running or coming
 * soonest, and how many come after it. A stretch that has ended is no plan for the task, so a task with
 * only those has no entry.
 */
function scheduledSummaries(db: Db, ids: TaskId[], now: Date): Map<TaskId, ScheduledSummary> {
  const coming = db
    .select({
      id: timeBlocks.id,
      taskId: timeBlocks.taskId,
      startAt: timeBlocks.startAt,
      endAt: timeBlocks.endAt,
    })
    .from(timeBlocks)
    .where(and(inArray(timeBlocks.taskId, ids), gt(timeBlocks.endAt, now)))
    .orderBy(asc(timeBlocks.startAt), asc(timeBlocks.id))
    .all();
  const summaries = new Map<TaskId, ScheduledSummary>();
  for (const { id, taskId, startAt, endAt } of coming) {
    const first = summaries.get(taskId);
    if (first) first.more += 1;
    else summaries.set(taskId, { id, startAt, endAt, more: 0 });
  }
  return summaries;
}
