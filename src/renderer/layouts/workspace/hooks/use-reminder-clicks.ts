import { useEffect } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import { events } from '@renderer/ipc';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';

/**
 * Opens what a clicked reminder is about (the `reminder.open` event; main has shown the window): a
 * meeting or scheduled time in its sheet on the calendar, as Home opens one, or the calendar for a
 * reminder about several. One sent for another workspace than this window's is dropped. Called by
 * the workspace layout.
 */
export function useReminderClicks(): void {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const openEntity = useOpenEntity();
  const navigate = useNavigate();
  useEffect(
    () =>
      events.on('reminder.open', ({ workspaceId: target, item }) => {
        if (target !== workspaceId) return;
        if (item === null) {
          navigate({ to: '/app/$workspaceId/calendar', params: { workspaceId } });
          return;
        }
        openEntity({
          id: item.id,
          startAt: new Date(item.startAt),
          originalStart: item.originalStart === null ? undefined : new Date(item.originalStart),
        });
      }),
    [workspaceId, openEntity, navigate],
  );
}
