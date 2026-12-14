import type { ReactNode } from 'react';
import { Calendar, CircleDot, Favorite, Delete } from '@renderer/components/ui/icons';
import type { ProjectListItem } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SelectionBar,
  SelectionBarAction,
  ValueMenuContent,
} from '@renderer/components';
import { useCommandShortcut, type ListPicker } from '@renderer/keyboard';
import { DueDateAction } from '@renderer/features/tasks/components/menus/TaskMenus';
import type { ProjectActions } from '../../hooks/use-project-actions';
import { PROJECT_STATUS_OPTIONS } from '../ProjectStatusPill';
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
 * date (D, the date picker) and Favorite (F) for every selected project, each key opening or running its button, Move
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
  const trashKeys = useCommandShortcut('row.trash', { as: 'menu' });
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
                  options={PROJECT_STATUS_OPTIONS}
                  value={shared}
                  onPick={(status) => actions.setStatusOf(projects, status)}
                />
              }
            />
            <DueDateAction {...menus} onPick={(date) => actions.setDueDateOf(projects, date)} />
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
            shortcut={trashKeys}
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
