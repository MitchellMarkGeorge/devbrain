import { useState, type ReactElement, type ReactNode } from 'react';
import { OpenExternal, Favorite, Delete } from '@renderer/components/ui/icons';
import type { ProjectListItem } from '@common/types';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@renderer/components';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { isSynced } from '@renderer/features/tasks/api/queries';
import type { ProjectActions } from '../../hooks/use-project-actions';

/**
 * The right-click menu over the projects' rows or cards: Open, Favorite, and Move to trash, for the
 * project whose `data-project-id` the click was in. `render` is the element the trigger draws.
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
              icon={OpenExternal}
              shortcut="↵"
              onClick={() => openEntity({ id: menuProject.id })}
            >
              Open
            </ContextMenuItem>
            <ContextMenuItem
              icon={Favorite}
              onClick={() => actions.setFavorite(menuProject, menuProject.favoritedAt === null)}
            >
              {menuProject.favoritedAt === null ? 'Favorite' : 'Unfavorite'}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={Delete}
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
