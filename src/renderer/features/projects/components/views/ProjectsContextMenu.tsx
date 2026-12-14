import { useState, type ReactElement, type ReactNode } from 'react';
import { Open, Favorite, Delete, CircleDot } from '@renderer/components/ui/icons';
import { fromDateString } from '@common/dates';
import type { ProjectListItem } from '@common/types';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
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
 * The right-click menu over the projects' rows or cards: Open, Status ›, Due date ›, Favorite, and
 * Move to trash, for the project whose `data-project-id` the click was in. A synced project's
 * status and date are its provider's, drawn disabled. `render` is the element the trigger draws.
 */
export function ProjectsContextMenu({
  projects,
  actions,
  render,
  children,
}: {
  /** the listed projects, to find the clicked one in */
  projects: readonly ProjectListItem[];
  actions: ProjectActions;
  render: ReactElement;
  children: ReactNode;
}) {
  const openEntity = useOpenEntity();
  const favoriteKeys = useCommandShortcut('row.favorite', { as: 'menu' });
  const trashKeys = useCommandShortcut('row.trash', { as: 'menu' });
  // the project whose row or card was right-clicked: the menu is drawn for it
  const [menuProject, setMenuProject] = useState<ProjectListItem | null>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={render}
        onContextMenu={(event) => {
          const item = (event.target as Element).closest<HTMLElement>('[data-project-id]');
          const project = item
            ? (projects.find((p) => p.id === item.dataset.projectId) ?? null)
            : null;
          setMenuProject(project);
          if (!project) event.preventDefault();
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {menuProject && (
          <>
            <ContextMenuItem
              icon={Open}
              shortcut="↵"
              onClick={() => openEntity({ id: menuProject.id })}
            >
              Open
            </ContextMenuItem>
            <ContextMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger icon={CircleDot} disabled={isSynced(menuProject)}>
                Status
              </DropdownMenuSubTrigger>
              <ValueMenuContent
                submenu
                label="Status"
                options={PROJECT_STATUS_OPTIONS}
                value={menuProject.status}
                onPick={(status) => actions.setStatus(menuProject, status)}
              />
            </DropdownMenuSub>
            <DateSubmenu
              label="Due date"
              value={menuProject.dueDate && fromDateString(menuProject.dueDate)}
              disabled={isSynced(menuProject)}
              onPick={(date) => actions.setDueDateOf([menuProject], date)}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={Favorite}
              shortcut={favoriteKeys}
              onClick={() => actions.setFavorite(menuProject, menuProject.favoritedAt === null)}
            >
              {menuProject.favoritedAt === null ? 'Favorite' : 'Unfavorite'}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={Delete}
              shortcut={trashKeys}
              variant="destructive"
              disabled={isSynced(menuProject)}
              onClick={() => actions.trash(menuProject)}
            >
              Move to trash
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
