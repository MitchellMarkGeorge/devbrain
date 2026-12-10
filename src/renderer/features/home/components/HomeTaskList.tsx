import { useImperativeHandle, useRef, useState } from 'react';
import type { TaskListItem } from '@common/types';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, TaskRow } from '@renderer/components';
import { rowWithFocus, useRangeSelection } from '@renderer/components/lib/selection';
import { KeyScope, useListCommands, type ListKeyTarget } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { TaskMenuItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import { TasksSelectionBar } from '@renderer/features/tasks/components/views/TasksSelectionBar';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import styles from './HomeTaskList.module.css';

/**
 * Today's tasks on Home: the Tasks page's rows without the link pill, so the title keeps its room
 * in the narrower column. They select as every list's do: the checkbox strip (Shift for a range),
 * the list keys while focus is in them (↑ ↓, `x`, ⌘A selects them all, Esc clears, ↵ opens), and
 * the Tasks page's selection bar floating over the page's bottom.
 */
export function HomeTaskList({ tasks }: { tasks: readonly TaskListItem[] }) {
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [focusedId, setFocusedId] = useState<string>();
  // the task whose row was right-clicked: the context menu is drawn for it
  const [menuTask, setMenuTask] = useState<TaskListItem | null>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const list = useRef<ListKeyTarget<TaskListItem>>(null);

  const ids = tasks.map((task) => task.id as string);
  // a task that has left the list (done, moved, trashed elsewhere) leaves the selection too
  const selected = new Set([...selectedIds].filter((id) => ids.includes(id)));
  const selectedTasks = tasks.filter((task) => selected.has(task.id));
  const range = useRangeSelection(ids, selected, setSelectedIds);
  const isSelectedAt = (index: number) => index >= 0 && selected.has(ids[index] ?? '');
  const tabStop = focusedId && ids.includes(focusedId) ? focusedId : ids[0];

  useImperativeHandle(list, () => {
    const current = () => rowWithFocus(rows.current) ?? tabStop;
    const focusAt = (index: number) => {
      const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
      if (id) rows.current.get(id)?.focus();
    };
    const targetOf = (by: number) => {
      const from = ids.indexOf(current() ?? '');
      return from >= 0 ? from + by : by < 0 ? ids.length - 1 : 0;
    };
    return {
      focusedItem: () => tasks.find((task) => task.id === current()),
      selectedItems: () => selectedTasks,
      moveFocus: (by) => {
        range.reset();
        focusAt(targetOf(by));
      },
      focusFirst: () => focusAt(0),
      focusLast: () => focusAt(ids.length - 1),
      extendSelection: (by) => {
        const from = current();
        const to = ids[Math.max(0, Math.min(ids.length - 1, targetOf(by)))];
        if (!to) return;
        rows.current.get(to)?.focus();
        range.extend(from, to);
      },
      selectAll: () => setSelectedIds(new Set(ids)),
      toggleSelected: () => {
        const id = current();
        if (id) range.toggle(id);
      },
      clearSelection: () => {
        range.reset();
        setSelectedIds(new Set());
      },
    };
  });

  const clearIfTrashed = (trashed: boolean) => {
    if (trashed) setSelectedIds(new Set());
  };
  const keys = useListCommands(list, {
    open: (task) => openEntity({ id: task.id }),
    setStatus: (items, status) => actions.setStatus(items, status),
    toggleFavorite: (items) => actions.toggleFavorite(items),
    trash: (items) => {
      actions.trash(items).then(clearIfTrashed);
    },
  });

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <KeyScope
              name="list"
              commands={keys}
              role="grid"
              aria-label="Today’s tasks"
              aria-multiselectable
              className={styles.rows}
            />
          }
          onContextMenu={(event) => {
            const row = (event.target as Element).closest<HTMLElement>('[data-task-id]');
            const task = tasks.find((each) => each.id === row?.dataset.taskId) ?? null;
            setMenuTask(task);
            if (!task) event.preventDefault();
          }}
        >
          {tasks.map((task, index) => (
            <TaskRow
              key={task.id}
              ref={(el) => {
                if (el) rows.current.set(task.id, el);
                else rows.current.delete(task.id);
              }}
              data-task-id={task.id}
              tabIndex={task.id === tabStop ? 0 : -1}
              onFocus={() => setFocusedId(task.id)}
              task={task}
              showLink={false}
              selected={selected.has(task.id)}
              selecting={selected.size > 0}
              joinPrev={isSelectedAt(index) && isSelectedAt(index - 1)}
              joinNext={isSelectedAt(index) && isSelectedAt(index + 1)}
              onSelect={(shift) => range.toggle(task.id, shift)}
              onOpen={() => openEntity({ id: task.id })}
              onOpenEntity={openEntity}
              onStatusChange={(status) => actions.setStatus([task], status)}
              onPriorityChange={(priority) => actions.setPriority([task], priority)}
              onDueDateChange={(date) => actions.setDueDate([task], date)}
            />
          ))}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuTask && (
            <TaskMenuItems
              task={tasks.find((task) => task.id === menuTask.id) ?? menuTask}
              actions={actions}
              onOpen={() => openEntity({ id: menuTask.id })}
            />
          )}
        </ContextMenuContent>
      </ContextMenu>
      <TasksSelectionBar
        tasks={selectedTasks}
        actions={actions}
        onClear={() => {
          setSelectedIds(new Set());
          list.current?.moveFocus(0);
        }}
      />
    </>
  );
}
