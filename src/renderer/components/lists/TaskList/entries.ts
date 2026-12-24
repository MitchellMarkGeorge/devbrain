import { treeOf, type TaskRowData, type TaskRowTree } from '../TaskRow';
import { TaskListGroup } from './types';

// One row of the flat list, with an `id` unique in the list: a task's own id, or its group's id
// for a heading (`group:…`) and a footer (`footer:…`)
export type Entry =
  | { kind: 'task'; id: string; task: TaskRowData; taskIndex: number; tree?: TaskRowTree }
  | { kind: 'heading'; id: string; group: TaskListGroup; first: boolean }
  | { kind: 'footer'; id: string; group: TaskListGroup };

export const idOf = (task: TaskRowData) => task.id as string;

// the flat list: each group's heading, its rows unless collapsed, and its footer
export function entriesOf(
  tasks: TaskRowData[] | undefined,
  groups: TaskListGroup[] | undefined,
  nested: boolean,
): Entry[] {
  let taskIndex = 0;
  const rows = (list: TaskRowData[]): Entry[] => {
    const trees = nested ? treeOf(list) : undefined;
    return list.map((task, i) => ({
      kind: 'task',
      id: idOf(task),
      task,
      taskIndex: taskIndex++,
      tree: trees?.[i],
    }));
  };
  if (!groups) return rows(tasks ?? []);
  return groups.flatMap((group, i) => [
    { kind: 'heading', id: `group:${group.id}`, group, first: i === 0 } as Entry,
    ...(group.collapsed ? [] : rows(group.tasks)),
    ...(group.footer != null && !group.collapsed
      ? [{ kind: 'footer', id: `footer:${group.id}`, group } as Entry]
      : []),
  ]);
}
