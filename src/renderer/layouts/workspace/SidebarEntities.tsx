import { useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { More, Notes, Projects } from '@renderer/components/ui/icons';
import type { Event, StampedEntity } from '@common/types';
import {
  resolveColor,
  SidebarGroup,
  SidebarHint,
  SidebarItem,
  StatusIcon,
  SyncStatus,
  useFormat,
} from '@renderer/components';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { entityLink, eventEntityRef } from '@renderer/shared/lib/entities';
import { hasIntegration, summarizeSync } from '@renderer/shared/lib/sync-state';
import { lowerFirst } from '@renderer/components/lib/text';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// The sidebar's Recents, Favorites and sync line (docs/renderer/implementation-plan.md, "App
// layout"), from core's lists; each item is a link to where its entity opens (entityLink).

const SHOWN = 5;
const MORE = 50;

/**
 * One recent or favorite: its entity's glyph (a task's status, a project's folder in its colour, a
 * note's page, an event's bar) and title, as a link to where it opens (an event in the calendar's
 * sheet on its day).
 */
function EntityItem({ item }: { item: StampedEntity<'viewedAt'> | StampedEntity<'favoritedAt'> }) {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  // an event reads the clock, in an item of its own: the others never re-render on the minute
  if (item.entityType === 'events') return <EventItem event={item.entity} />;
  // every stamped entity has a page; an id of none would stay an item that goes nowhere
  const link = entityLink(workspaceId, { id: item.entity.id });
  const render = link ? <Link {...link} /> : undefined;
  switch (item.entityType) {
    case 'tasks':
      return (
        <SidebarItem icon={<StatusIcon status={item.entity.status} />} render={render}>
          {item.entity.title}
        </SidebarItem>
      );
    case 'projects':
      return (
        <SidebarItem icon={Projects} iconColor={resolveColor(item.entity.color)} render={render}>
          {item.entity.title}
        </SidebarItem>
      );
    case 'notes':
      return (
        <SidebarItem icon={Notes} render={render}>
          {item.entity.title || 'Untitled'}
        </SidebarItem>
      );
  }
}

/** A recent or favorite event, linked to its day; a series to its next meeting, so it reads the clock. */
function EventItem({ event }: { event: Event }) {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const { now } = useFormat('minute');
  const link = entityLink(workspaceId, eventEntityRef(event, now));
  return (
    <SidebarItem
      bar={resolveColor(event.color, 'blue')}
      render={link ? <Link {...link} /> : undefined}
    >
      {event.title}
    </SidebarItem>
  );
}

/** The five entities viewed last; in a new workspace, what the group will hold. */
export function SidebarRecents() {
  const { trpc } = useWorkspaceApi();
  const recents = useQuery(trpc.recents.list.queryOptions({ limit: SHOWN }));
  const items = recents.data?.items ?? [];
  if (!recents.data) return null;
  if (items.length === 0) {
    // nothing opened yet: the group says what it will hold
    return (
      <SidebarGroup label="Recents">
        <SidebarHint>What you open shows here.</SidebarHint>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup label="Recents">
      {items.map((item) => (
        <EntityItem key={item.entity.id} item={item} />
      ))}
    </SidebarGroup>
  );
}

/** The five favorited last, and "More" for the rest. */
export function SidebarFavorites() {
  const { trpc } = useWorkspaceApi();
  const [all, setAll] = useState(false);
  const favorites = useQuery(trpc.favorites.list.queryOptions({ limit: all ? MORE : SHOWN }));
  const items = favorites.data?.items ?? [];
  if (!favorites.data) return null;
  if (items.length === 0) {
    // nothing starred yet: the group says how to fill it
    return (
      <SidebarGroup label="Favorites">
        <SidebarHint>Favorite a task, note or project to keep it here.</SidebarHint>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup label="Favorites">
      {items.map((item) => (
        <EntityItem key={item.entity.id} item={item} />
      ))}
      {!all && favorites.data?.nextCursor && (
        <SidebarItem icon={More} onClick={() => setAll(true)}>
          More
        </SidebarItem>
      )}
    </SidebarGroup>
  );
}

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/**
 * The sync line after the footer's actions, for every source that syncs. While none does it
 * says "Sync off" if an integration is set up (turned off, or its sources are) and invites to "Set up
 * sync" if none is; it shows nothing until `sync.status` first answers, nor before a source's first
 * sync ends. A sync that went well says how long ago ("Synced 2m ago"). Kept fresh by the
 * invalidator (`sources.changed`, `sync.progress`). Its line opens Integrations; Retry runs
 * `sync.now`. Signed out opens the provider's own page, where Reconnect is.
 */
export function SidebarSync() {
  const { trpc } = useWorkspaceApi();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const navigate = useNavigate();
  const format = useFormat('minute');
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const status = useQuery(trpc.sync.status.queryOptions());
  const syncNow = useMutation({
    ...trpc.sync.now.mutationOptions(),
    onError: useMutationErrorToast("Couldn't sync"),
  });
  const openIntegrations = () =>
    navigate({ to: '/app/$workspaceId/settings/integrations', params: { workspaceId } });
  // nothing until the first answer, so a workspace that syncs never flashes "Set up sync"
  if (!status.data) return null;
  const summary = summarizeSync(status.data, online, format.now);
  if (!summary) {
    const state = hasIntegration(status.data) ? 'off' : 'none';
    return <SyncStatus state={state} onOpen={openIntegrations} />;
  }
  const { provider, syncedAt } = summary;
  // a source that hasn't synced yet is about to: nothing to say until it has
  if (summary.state === 'synced' && !syncedAt) return null;
  return (
    <SyncStatus
      state={summary.state}
      syncedAt={syncedAt ? lowerFirst(format.formatRelative(syncedAt)) : undefined}
      retryAt={summary.retryAt ? format.formatTime(summary.retryAt) : undefined}
      onOpen={
        provider
          ? () =>
              navigate({
                to: '/app/$workspaceId/settings/integrations/$provider',
                params: { workspaceId, provider },
              })
          : openIntegrations
      }
      onRetry={() => syncNow.mutate(undefined)}
    />
  );
}
