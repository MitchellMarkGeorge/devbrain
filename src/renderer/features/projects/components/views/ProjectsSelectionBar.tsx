import type { ReactNode } from 'react';
import { Calendar, CircleDot, Favorite, Delete } from '@renderer/components/ui/icons';
import { ProjectStatus, type ProjectListItem } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUSES,
  ProjectStatusIcon,
  SelectionBar,
  SelectionBarAction,
  ValueMenuContent,
  type ValueMenuOption,
} from '@renderer/components';
import { useCommandShortcut, type ListPicker } from '@renderer/keyboard';
import { DateItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import type { ProjectActions } from '../../hooks/use-project-actions';
import styles from './ProjectsView.module.css';

/** The pickers the projects' bar has: a project has a status and a due date. */
export const PROJECT_PICKERS = ['status', 'due'] as const satisfies readonly ListPicker[];

export interface ProjectsSelectionBarProps {
  /** the selected projects, loaded */
  projects: ProjectListItem[];
  actions: ProjectActions;
  onClear: () => void;
  /** the picker that is open (its key, S or D, or its button), and the change of it */
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
}

const ABOVE = { side: 'top', align: 'start', sideOffset: 8 } as const;

const STATUS_OPTIONS: ValueMenuOption<ProjectStatus>[] = PROJECT_STATUSES.map((status, i) => ({
  value: status,
  label: PROJECT_STATUS_LABELS[status],
  icon: <ProjectStatusIcon status={status} decorative />,
  key: String(i + 1),
  shortcut: String(i + 1),
}));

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
  icon: typeof Calendar;
  label: string;
  command: string;
  kind: ListPicker;
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
  menu: ReactNode;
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

/**
 * The selection bar over the projects list, as the tasks list's: the count, then Status (S), Due
 * (D) and Favorite (F) for every selected project, each key opening or running its button, Move
 * to trash under "more", and clear.
 */
export function ProjectsSelectionBar({
  projects,
  actions,
  onClear,
  picker,
  onPickerChange,
}: ProjectsSelectionBarProps) {
  const favoriteKeys = useCommandShortcut('row.favorite');
  const allFavorites = projects.every((project) => project.favoritedAt);
  // the status every selected project shares, ticked in the menu
  const shared = projects.every((project) => project.status === projects[0]?.status)
    ? projects[0]?.status
    : undefined;
  const menus = { picker, onPickerChange };
  return (
    <div className={styles.bar}>
      <SelectionBar
        open={projects.length > 0}
        count={projects.length}
        floating={false}
        aria-label="Selected projects"
        onClear={onClear}
        actions={
          <>
            <MenuAction
              {...menus}
              icon={CircleDot}
              label="Status"
              command="row.openStatusMenu"
              kind="status"
              menu={
                <ValueMenuContent
                  {...ABOVE}
                  label="Status"
                  options={STATUS_OPTIONS}
                  value={shared}
                  onPick={(status) => actions.setStatusOf(projects, status)}
                />
              }
            />
            <MenuAction
              {...menus}
              icon={Calendar}
              label="Due"
              command="row.openDueMenu"
              kind="due"
              menu={
                <DropdownMenuContent {...ABOVE} width="sm" aria-label="Due date">
                  <DateItems onPick={(date) => actions.setDueDateOf(projects, date)} />
                </DropdownMenuContent>
              }
            />
            <SelectionBarAction
              icon={Favorite}
              keys={favoriteKeys}
              onClick={() => actions.toggleFavorite(projects)}
              label={allFavorites ? 'Unfavorite' : 'Favorite'}
            />
          </>
        }
        more={
          <DropdownMenuItem
            icon={Delete}
            shortcut="⌘⌫"
            variant="destructive"
            onClick={() => {
              actions.trashAll(projects).then((moved) => {
                if (moved) onClear();
              });
            }}
          >
            Move to trash
          </DropdownMenuItem>
        }
      />
    </div>
  );
}
