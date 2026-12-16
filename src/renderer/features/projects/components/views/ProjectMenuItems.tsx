import { Open, Favorite, Delete, CircleDot } from '@renderer/components/ui/icons';
import { fromDateString } from '@common/dates';
import type { ProjectListItem } from '@common/types';
import {
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  ValueMenuContent,
} from '@renderer/components';
import { useCommandShortcut } from '@renderer/keyboard';
import { DateSubmenu } from '@renderer/features/tasks/components/menus/TaskMenus';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { isSynced } from '@renderer/features/tasks/api/queries';
import type { ProjectActions } from '../../hooks/use-project-actions';
import { PROJECT_STATUS_OPTIONS } from '../ProjectStatusPill';

/**
 * A project's right-click menu, on its row or card: Open, Status ›, Due date ›, Favorite, and Move
 * to trash. A synced project's status and date are its provider's, drawn disabled.
 */
export function ProjectMenuItems({
  project,
  actions,
}: {
  project: ProjectListItem;
  actions: ProjectActions;
}) {
  const openEntity = useOpenEntity();
  const favoriteKeys = useCommandShortcut('row.favorite', { as: 'menu' });
  const trashKeys = useCommandShortcut('row.trash', { as: 'menu' });
  return (
    <>
      <ContextMenuItem icon={Open} shortcut="↵" onClick={() => openEntity({ id: project.id })}>
        Open
      </ContextMenuItem>
      <ContextMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={CircleDot} disabled={isSynced(project)}>
          Status
        </DropdownMenuSubTrigger>
        <ValueMenuContent
          submenu
          label="Status"
          options={PROJECT_STATUS_OPTIONS}
          value={project.status}
          onPick={(status) => actions.setStatus(project, status)}
        />
      </DropdownMenuSub>
      <DateSubmenu
        label="Due date"
        value={project.dueDate && fromDateString(project.dueDate)}
        disabled={isSynced(project)}
        onPick={(date) => actions.setDueDateOf([project], date)}
      />
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={Favorite}
        shortcut={favoriteKeys}
        onClick={() => actions.setFavorite(project, project.favoritedAt === null)}
      >
        {project.favoritedAt === null ? 'Favorite' : 'Unfavorite'}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={Delete}
        shortcut={trashKeys}
        variant="destructive"
        disabled={isSynced(project)}
        onClick={() => actions.trash(project)}
      >
        Move to trash
      </ContextMenuItem>
    </>
  );
}
