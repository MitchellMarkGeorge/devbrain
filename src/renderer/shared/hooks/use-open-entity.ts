import { useCallback } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import { entityLink, type EntityRef } from '../lib/entities';

/**
 * Opens an entity where it lives, by its id: a task, project or note's page, or an event in the
 * calendar's sheet. Search results, entity pills and the editor's `onOpenEntity` open through it;
 * the sidebar's Recents and Favorites link to the same `entityLink`. It reads the workspace from
 * the URL loosely, as the editor's host is made at the window's root, around the dialogs: outside
 * a workspace's pages (onboarding) there is nothing to open, and it does nothing.
 */
export function useOpenEntity(): (entity: EntityRef) => void {
  const { workspaceId } = useParams({ strict: false });
  const navigate = useNavigate();
  return useCallback(
    (entity) => {
      if (!workspaceId) return;
      const link = entityLink(workspaceId, entity);
      if (link) navigate(link);
    },
    [workspaceId, navigate],
  );
}
