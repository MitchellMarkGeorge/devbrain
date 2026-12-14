import {
  Calendar,
  Priority,
  Circle,
  Projects,
  Favorite,
  Delete,
} from '@renderer/components/ui/icons';
import type { TaskListItem, TaskStatus } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PriorityMenuContent,
  SelectionBar,
  SelectionBarAction,
  StatusMenuContent,
} from '@renderer/components';
import { DateItems, ProjectItems } from '../menus/TaskMenus';
import { useCommandShortcut, type ListPicker } from '@renderer/keyboard';
import type { TaskActions } from '../../hooks/use-task-actions';
import styles from './TasksView.module.css';
import { PickerSearchFilter } from '@renderer/features/search/components/picker-search';

export interface TasksSelectionBarProps {
  /** the selected tasks, loaded */
  tasks: TaskListItem[];
  actions: TaskActions;
  onClear: () => void;
  /** the picker that is open (its key, S P D M, or its button), and the change of it */
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
}

// a SelectionBar action that opens a menu: `menu` is its popup, open while `picker` is `kind`;
// the key that opens it shows on the button
function MenuAction({
  icon,
  label,
  command,
  kind,
  picker,
  onPickerChange,
  menu,
}: {
  icon: typeof Circle;
  label: string;
  command: string;
  kind: ListPicker;
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
  menu: React.ReactNode;
}) {
  const keys = useCommandShortcut(command);
  return (
    <DropdownMenu
      open={picker === kind}
      onOpenChange={(open) => onPickerChange(open ? kind : picker === kind ? null : picker)}
    >
      <DropdownMenuTrigger render={<SelectionBarAction icon={icon} label={label} keys={keys} />} />
      {menu}
    </DropdownMenu>
  );
}

const ABOVE = { side: 'top', align: 'start', sideOffset: 8 } as const;

/**
 * The selection bar (Figma `7424:38163`) over the list and group views: the count, then Status
 * (S), Priority (P), Due (D) and Move (M) for every selected task at once, each key opening the
 * button's picker (`tasks.updateMany`, all or
 * nothing), a "more" menu with Favorite and Move to trash (`archive.archiveTasks`), and clear.
 */
export function TasksSelectionBar({
  tasks,
  actions,
  onClear,
  picker,
  onPickerChange,
}: TasksSelectionBarProps) {
  const done = (run: () => unknown) => () => {
    run();
  };
  const shared = { picker, onPickerChange };
  return (
    <div className={styles.bar}>
      <SelectionBar
        open={tasks.length > 0}
        count={tasks.length}
        floating={false}
        onClear={onClear}
        actions={
          <>
            <MenuAction
              {...shared}
              icon={Circle}
              label="Status"
              command="row.openStatusMenu"
              kind="status"
              menu={
                <StatusMenuContent
                  {...ABOVE}
                  status={0 as TaskStatus}
                  onPick={(status) => actions.setStatus(tasks, status)}
                />
              }
            />
            <MenuAction
              {...shared}
              icon={Priority}
              label="Priority"
              command="row.openPriorityMenu"
              kind="priority"
              menu={
                <PriorityMenuContent
                  {...ABOVE}
                  priority={undefined}
                  onPick={(priority) => actions.setPriority(tasks, priority)}
                />
              }
            />
            <MenuAction
              {...shared}
              icon={Calendar}
              label="Due"
              command="row.openDueMenu"
              kind="due"
              menu={
                <DropdownMenuContent {...ABOVE} width="sm" aria-label="Due date">
                  <DateItems onPick={(date) => actions.setDueDate(tasks, date)} />
                </DropdownMenuContent>
              }
            />
            <PickerSearchFilter>
              <MenuAction
                {...shared}
                icon={Projects}
                label="Move"
                command="row.openProjectMenu"
                kind="project"
                menu={
                  <DropdownMenuContent {...ABOVE} width="lg" aria-label="Project">
                    <ProjectItems
                      projectId={undefined}
                      onPick={(id) => actions.setProject(tasks, id)}
                    />
                  </DropdownMenuContent>
                }
              />
            </PickerSearchFilter>
          </>
        }
        more={
          <>
            <DropdownMenuItem icon={Favorite} onClick={done(() => actions.toggleFavorite(tasks))}>
              {tasks.every((task) => task.favoritedAt) ? 'Unfavorite' : 'Favorite'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={Delete}
              shortcut="⌘⌫"
              variant="destructive"
              onClick={() => {
                actions.trash(tasks).then((moved) => {
                  if (moved) onClear();
                });
              }}
            >
              Move to trash
            </DropdownMenuItem>
          </>
        }
      />
    </div>
  );
}
