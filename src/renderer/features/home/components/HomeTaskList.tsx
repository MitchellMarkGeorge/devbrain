import { useImperativeHandle, useRef, useState } from 'react';
import type { TaskListItem } from '@common/types';
import { ItemContextMenu, TaskRow } from '@renderer/components';
import { rowWithFocus } from '@renderer/components/lib/selection';
import { KeyScope, useListCommands, type ListKeyTarget } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { TaskMenuItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import styles from './HomeTaskList.module.css';

/**
 * Today's tasks on Home, and a project's Up next on its Overview: the Tasks page's rows in their
 * compact form (no selection strip, no link pill, so the title keeps its room in the narrower
 * column). Home doesn't select: a row's status,
 * priority and date change from the row, its menu and the list keys while focus is in the rows (↑
 * ↓, ↵ opens, 1–3, F, ⌘⌫, on the focused row).
 */
export function HomeTaskList({
  tasks,
  label = 'Today’s tasks',
  showProject,
}: {
  tasks: readonly TaskListItem[];
  /** the list's accessible name */
  label?: string;
  /** each row's project pill (the default); `false` for one project's tasks (its Overview) */
  showProject?: boolean;
}) {
  const actions = useTaskActions();
  const openEntity = useOpenEntity();
  const [focusedId, setFocusedId] = useState<string>();
  const rows = useRef(new Map<string, HTMLDivElement>());
  const list = useRef<ListKeyTarget<TaskListItem>>(null);

  const ids = tasks.map((task) => task.id as string);
  const tabStop = focusedId && ids.includes(focusedId) ? focusedId : ids[0];

  useImperativeHandle(list, () => {
    const current = () => rowWithFocus(rows.current) ?? tabStop;
    const focusAt = (index: number) => {
      const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
      if (id) rows.current.get(id)?.focus();
    };
    return {
      focusedItem: () => tasks.find((task) => task.id === current()),
      // nothing is ever selected: the keys act on the focused row
      selectedItems: () => [],
      moveFocus: (by) => {
        const from = ids.indexOf(current() ?? '');
        focusAt(from >= 0 ? from + by : by < 0 ? ids.length - 1 : 0);
      },
      focusFirst: () => focusAt(0),
      focusLast: () => focusAt(ids.length - 1),
      toggleSelected: () => {},
      clearSelection: () => {},
    };
  });

  const keys = useListCommands(list, {
    open: (task) => openEntity({ id: task.id }),
    setStatus: (items, status) => actions.setStatus(items, status),
    toggleFavorite: (items) => actions.toggleFavorite(items),
    trash: (items) => {
      actions.trash(items);
    },
  });

  return (
    <KeyScope
      name="list"
      // ambient, as every page's list: ↓ and J work on arriving at Home, on its first list
      ambient
      commands={keys}
      role="grid"
      aria-label={label}
      // its own element, the rows' column: without it the scope is `display: contents`, and
      // the rows take the gap of whatever holds them (a page section's 8px)
      render={<div className={styles.rows} />}
    >
      {tasks.map((task) => (
        <ItemContextMenu
          key={task.id}
          menu={
            <TaskMenuItems
              task={task}
              actions={actions}
              onOpen={() => openEntity({ id: task.id })}
            />
          }
          render={
            <TaskRow
              ref={(el) => {
                if (el) rows.current.set(task.id, el);
                else rows.current.delete(task.id);
              }}
              data-task-id={task.id}
              tabIndex={task.id === tabStop ? 0 : -1}
              onFocus={() => setFocusedId(task.id)}
              task={task}
              compact
              showProject={showProject}
              onOpen={() => openEntity({ id: task.id })}
              onOpenEntity={openEntity}
              onStatusChange={(status) => actions.setStatus([task], status)}
              onPriorityChange={(priority) => actions.setPriority([task], priority)}
              onDueDateChange={(date) => actions.setDueDate([task], date)}
            />
          }
        />
      ))}
    </KeyScope>
  );
}
