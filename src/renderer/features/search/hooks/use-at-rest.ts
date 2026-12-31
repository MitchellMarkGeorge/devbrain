import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Event, Note, Project, SearchEntityType, Task } from '@common/types';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/** A task, note, project or event, tagged with its type as the recents list tags them. */
export type EntityItem =
  | { entityType: 'tasks'; entity: Task }
  | { entityType: 'notes'; entity: Note }
  | { entityType: 'projects'; entity: Project }
  | { entityType: 'events'; entity: Event };

export interface AtRest {
  /** the type it lists */
  type: SearchEntityType;
  /** the group's label */
  label: string;
  /** how the rows are ordered: by last update, or (events) by last view */
  by: 'updated' | 'viewed';
  items: EntityItem[];
  /** it couldn't be read, so `items` is empty without the type being */
  failed: boolean;
}

const LIMIT = 10;

/**
 * What ⌘K lists for a type filter while nothing is typed: the type's most recently updated tasks,
 * notes or projects, or its most recently viewed events (no route lists events by update).
 * Undefined while it loads, or when `type` is null (the "All" filter, or something is typed). The
 * same object until what it lists changes.
 */
export function useAtRest(type: SearchEntityType | null): AtRest | undefined {
  const { trpc } = useWorkspaceApi();
  const sort = { sortBy: 'updatedAt' as const, direction: 'desc' as const };
  const tasks = useQuery({
    ...trpc.tasks.list.queryOptions({ sort, limit: LIMIT }),
    enabled: type === 'task',
  });
  const notes = useQuery({
    ...trpc.notes.list.queryOptions({ sort, limit: LIMIT }),
    enabled: type === 'note',
  });
  const projects = useQuery({
    ...trpc.projects.list.queryOptions({ sort, limit: LIMIT }),
    enabled: type === 'project',
  });
  const events = useQuery({
    ...trpc.recents.list.queryOptions({ entityType: 'events', limit: LIMIT }),
    enabled: type === 'event',
  });

  const failed =
    type !== null && { task: tasks, note: notes, project: projects, event: events }[type].isError;
  const [taskPage, notePage, projectPage, eventPage] = [
    tasks.data,
    notes.data,
    projects.data,
    events.data,
  ];
  return useMemo(() => {
    if (type === null) return undefined;
    const items = ((): EntityItem[] | undefined => {
      switch (type) {
        case 'task':
          return taskPage?.items.map((entity) => ({ entityType: 'tasks', entity }));
        case 'note':
          return notePage?.items.map((entity) => ({ entityType: 'notes', entity }));
        case 'project':
          return projectPage?.items.map((entity) => ({ entityType: 'projects', entity }));
        case 'event':
          return eventPage?.items;
      }
    })();
    if (!items && !failed) return undefined;
    return {
      type,
      ...(type === 'event'
        ? { label: 'Recent', by: 'viewed' as const }
        : { label: 'Recently updated', by: 'updated' as const }),
      items: items ?? [],
      failed: !items,
    };
  }, [type, failed, taskPage, notePage, projectPage, eventPage]);
}
