import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { LinkTo, Add } from '@renderer/components/ui/icons';
import type { NoteId, TaskId } from '@common/ids';
import { TaskStatus, type TaskListItem } from '@common/types';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  LinkedTaskRow,
  PillPopover,
  ProgressRing,
} from '@renderer/components';
import { TaskMenuItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import { TaskPicker } from '../menus/NoteMenus';
import { noteTasksQuery, tasksSummary } from '../../api/queries';
import styles from './NotePage.module.css';

export interface NoteTasksPillProps {
  noteId: NoteId;
  /** "New": Create task, linked to the note */
  onNewTask: () => void;
  /** "Link": links an existing task to the note */
  onLinkTask: (id: TaskId) => void;
  /** opens a task (a click on its row, ↵, the menu's Open task): the page's task sheet */
  onOpenTask: (id: TaskId) => void;
}

/**
 * A note's Tasks, as a pill under its title (`PillPopover`): "2 tasks · 1 in progress" after a
 * ring of how many are done, opening the tasks made from it (`linkedNoteId`) under "Tasks", with
 * Link and New. Each row changes status at once and opens in the task sheet on click or ↵, with
 * the row menu on right-click. With no tasks there is no pill: "+ Link" offers both.
 */
export function NoteTasksPill({ noteId, onNewTask, onLinkTask, onOpenTask }: NoteTasksPillProps) {
  const query = useInfiniteQuery(noteTasksQuery(noteId));
  const tasks = useMemo<TaskListItem[]>(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id as string, t])), [tasks]);
  const actions = useTaskActions();
  const [open, setOpen] = useState(false);
  const [menuTask, setMenuTask] = useState<TaskListItem | null>(null);
  const summary = tasksSummary(tasks.map((task) => task.status));

  // the sheet or the create dialog takes over from the popover
  const openTask = (id: TaskId) => {
    setOpen(false);
    onOpenTask(id);
  };

  // with none, "+ Link" offers New and Link
  if (!summary) return null;
  const done = tasks.filter((task) => task.status === TaskStatus.COMPLETED).length;
  return (
    <PillPopover
      // the label says how many; the ring is only its picture, so it isn't read out too
      glyph={
        <span aria-hidden style={{ display: 'contents' }}>
          <ProgressRing value={done} total={tasks.length} size={12} />
        </span>
      }
      label={summary}
      heading="Tasks"
      open={open}
      onOpenChange={setOpen}
      data-testid="note-tasks-pill"
      action={
        <>
          <TaskPicker
            exclude={new Set(byId.keys())}
            onPick={onLinkTask}
            trigger={
              <Button size="sm" variant="ghost" icon={LinkTo}>
                Link
              </Button>
            }
          />
          <Button
            size="sm"
            variant="ghost"
            icon={Add}
            onClick={() => {
              setOpen(false);
              onNewTask();
            }}
          >
            New
          </Button>
        </>
      }
    >
      <ContextMenu>
        <ContextMenuTrigger
          render={<div data-testid="note-tasks" />}
          onContextMenu={(event) => {
            const row = (event.target as Element).closest<HTMLElement>('[data-task-id]');
            const found = row ? (byId.get(row.dataset.taskId ?? '') ?? null) : null;
            setMenuTask(found);
            if (!found) event.preventDefault();
          }}
        >
          {tasks.map((task) => (
            <LinkedTaskRow
              key={task.id}
              data-task-id={task.id}
              task={task}
              onStatusChange={(status) => actions.setStatus([task], status)}
              onOpen={() => openTask(task.id)}
            />
          ))}
          {query.hasNextPage && (
            <button
              type="button"
              className={styles.more}
              disabled={query.isFetchingNextPage}
              onClick={() => query.fetchNextPage()}
            >
              Show more
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuTask && (
            <TaskMenuItems
              task={byId.get(menuTask.id) ?? menuTask}
              actions={actions}
              onOpen={() => openTask(menuTask.id)}
            />
          )}
        </ContextMenuContent>
      </ContextMenu>
    </PillPopover>
  );
}
