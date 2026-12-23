import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { toDateString } from '@common/dates';
import { useCallback, useMemo } from 'react';
import { hexColorSchema } from '@common/color';
import type { Event, SearchResult, OriginalStart } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import type {
  EditorEntity,
  EditorEntityType,
  EditorHost,
  EditorHostOptions,
  MentionType,
} from '@renderer/editor/types';
import { useOpenEntity } from './use-open-entity';
import { eventEntityRef } from '../lib/entities';
import { linkEventsQuery } from '../api/events';
import { linkRange, occurrencesToPick } from '../lib/calendar/link-occurrences';
import { occurrenceToLink } from '@common/occurrences';
import { createFormat, useFormat } from '@renderer/components';
import { useMutationErrorToast } from '../lib/mutation-errors';
import { defaultDueDate } from '../lib/task-defaults';
import { originalStartToDate } from '@common/original-starts';

/**
 * The open workspace's editor hosts, for WorkspaceEditorHostProvider (../components): makes each
 * editor's from its options. "@" searches the workspace, links open through `workspace.openUrl`,
 * and a pill opens its entity where it lives (useOpenEntity; an event on its day, once its pill has
 * loaded it). A task made from text (Turn into task, only in an item's own text: `ownerId`) takes
 * the settings' default priority and due date, as the New task dialog does, and `newTaskOptions`'s
 * project and note. A note made from "@" (Create note, in an item's own text too) goes in that
 * project. "/task" opens the New task dialog through `openNewTaskDialog`, with the same
 * project and note; without one there is no "/task". `ownerId` is the item whose text the editor
 * holds: "@" never offers it, as an item can't mention itself (core ignores such a link too).
 */
export function useWorkspaceEditorHost(): (options: EditorHostOptions) => EditorHost {
  const queryClient = useQueryClient();
  // a link that can't be opened (main refuses an unsafe one) says so, rather than nothing happening
  const { mutate: openUrl } = useMutation({
    ...trpc.workspace.openUrl.mutationOptions(),
    onError: useMutationErrorToast('Couldn’t open the link'),
  });
  const showError = useMutationErrorToast('Couldn’t create the task');
  const showNoteError = useMutationErrorToast('Couldn’t create the note');
  // the "@" menu's quiet text on the right, in the app's date format
  const { formatDate } = useFormat();
  const openEntity = useOpenEntity();

  // the workspace's own actions, the same for every editor
  const shared = useMemo(
    () => ({
      // core checks the URL again and opens only http and https
      onOpenUrl: (url: string) => openUrl({ url }),
      // an occurrence as its pill loaded it (`events.getInstance`), or by its link's start until
      // it has; an event as its pill loaded it (`events.get`): a series on the occurrence it
      // opens on
      onOpenEntity(
        type: EditorEntityType,
        id: string,
        entity?: EditorEntity,
        originalStart?: OriginalStart | null,
      ) {
        if (type === 'event' && originalStart) {
          openEntity(
            entity
              ? {
                  id: entity.id,
                  startAt: entity.startAt,
                  originalStart: entity.originalStart,
                  cancelled: entity.cancelled,
                }
              : { id, startAt: originalStartToDate(originalStart), originalStart },
          );
          return;
        }
        const event =
          type === 'event'
            ? queryClient.getQueryData<Event>(trpc.events.get.queryKey({ id: id as Event['id'] }))
            : undefined;
        openEntity(event ? eventEntityRef(event, new Date()) : { id, startAt: entity?.startAt });
      },
    }),
    [openUrl, openEntity, queryClient],
  );

  return useCallback(
    ({ ownerId, newTaskOptions = {}, openNewTaskDialog }: EditorHostOptions): EditorHost => {
      const { projectId, linkedNoteId } = newTaskOptions;
      return {
        ...shared,
        async searchEntities(query: string, types: MentionType[]): Promise<EditorEntity[]> {
          let results: SearchResult[];
          try {
            results = await queryClient.query(
              trpc.search.search.queryOptions({ query, entityType: types, limit: 20 }),
            );
          } catch {
            // a query search cannot read yet ("@(") finds nothing rather than failing the menu
            return [];
          }
          const found = results.filter((result) => result.entity.id !== ownerId);
          // a repeating event is offered as its meetings around now, as the link pickers list them
          const repeating = found.some(
            (result) => result.entityType === 'event' && result.entity.recurrenceRule,
          );
          const now = new Date();
          const listed = repeating ? await linkEvents(queryClient, now) : [];
          const dayOf = (at: Date) =>
            DateTime.fromJSDate(at).year === DateTime.fromJSDate(now).year
              ? DateTime.fromJSDate(at).toFormat('ccc, LLL d')
              : formatDate(at);
          return found.flatMap((result): EditorEntity[] => {
            const entity = toEditorEntity(result);
            switch (result.entityType) {
              case 'event': {
                const event = result.entity;
                if (!event.recurrenceRule) return [{ ...entity, meta: dayOf(event.startAt) }];
                return meetingsOf(listed, event, now).map((meeting) => ({
                  ...entity,
                  ...meeting,
                  meta: dayOf(meeting.startAt),
                }));
              }
              case 'task':
                return [
                  {
                    ...entity,
                    meta: result.entity.dueDate ? formatDate(result.entity.dueDate) : undefined,
                  },
                ];
              case 'note':
                return [
                  {
                    ...entity,
                    meta: result.entity.updatedAt
                      ? // against the moment of the search: the hook's own `now` is the start of
                        // today, which would read a note changed this afternoon as "In 15h"
                        createFormat(now).formatRelative(result.entity.updatedAt)
                      : undefined,
                  },
                ];
              default:
                return [entity];
            }
          });
        },
        // only in an item's own text: in a create dialog the task would be made at once, before
        // the item it belongs in
        createTask: ownerId
          ? async (title: string): Promise<EditorEntity | null> => {
              try {
                const settings = await queryClient.query(trpc.settings.get.queryOptions());
                const due = defaultDueDate(settings.tasks.defaultDueDate, new Date());
                const task = await ipc.tasks.create.mutate({
                  title,
                  priority: settings.tasks.defaultPriority,
                  dueDate: due && toDateString(due),
                  projectId: projectId ?? undefined,
                  linkedNoteId,
                });
                return { type: 'task', id: task.id, title: task.title, status: task.status };
              } catch (error) {
                showError(error);
                return null;
              }
            }
          : undefined,
        // The "@" menu's Create note, in the page's project. As Turn into task, only in an item's
        // own text: a create dialog can still be cancelled, which would leave a note nothing
        // links to, and its project is not settled until it is saved.
        createNote: ownerId
          ? async (title: string): Promise<EditorEntity | null> => {
              try {
                const note = await ipc.notes.create.mutate({
                  title,
                  projectId: projectId ?? undefined,
                });
                return { type: 'note', id: note.id, title: note.title };
              } catch (error) {
                showNoteError(error);
                return null;
              }
            }
          : undefined,
        openNewTask: openNewTaskDialog
          ? (title?: string) => openNewTaskDialog({ defaults: { title, projectId, linkedNoteId } })
          : undefined,
      };
    },
    [shared, queryClient, showError, showNoteError, formatDate],
  );
}

/**
 * A search result as the "@" menu's entity, read from the entity it found: its title ("Untitled"
 * without one), a task's
 * status and a project's or event's own colour. Colours from core are untrusted, so one that isn't
 * #rrggbb is left out and the menu draws its default (docs/security/untrusted-content.md).
 */
export function toEditorEntity(result: SearchResult): EditorEntity {
  const { entity } = result;
  const color = hexColorSchema.safeParse(
    result.entityType === 'project' || result.entityType === 'event' ? result.entity.color : null,
  );
  return {
    type: result.entityType,
    id: entity.id,
    // a note not named yet reads as it does everywhere else, in its row and as its link's label
    title: entity.title || 'Untitled',
    ...(result.entityType === 'task' && { status: result.entity.status }),
    ...(color.success && { color: color.data }),
  };
}

// the events the link pickers read around now, or none when they can't be read (the menu then
// offers each series alone)
async function linkEvents(queryClient: QueryClient, now: Date): Promise<Event[]> {
  try {
    return await queryClient.query(linkEventsQuery(now));
  } catch {
    return [];
  }
}

/**
 * The meetings of a series the "@" menu offers in its place (docs/calendar/occurrence-links.md,
 * "Mentions"): its next, counting today's, then the one before it, as the link pickers list them
 * (`occurrencesToPick`: an override at its own time, a cancelled one left out). When neither is in
 * the pickers' range, the one a picker links (`occurrenceToLink`). Each with its original start,
 * which the link names, and where it starts now.
 */
export function meetingsOf(
  events: readonly Event[],
  series: Event,
  now: Date,
): { originalStart: OriginalStart; startAt: Date }[] {
  const today = DateTime.fromJSDate(now).startOf('day').toJSDate();
  const instances = occurrencesToPick(events, linkRange(now)).filter(
    (instance) => instance.link.linkedEventId === series.id,
  );
  const next = instances.find((instance) => instance.start >= today);
  const before = instances.filter((instance) => instance.start < today).at(-1);
  const around = [next, before]
    .filter((instance) => instance !== undefined)
    .map((instance) => ({
      originalStart: instance.link.linkedEventOriginalStart,
      startAt: instance.start,
    }));
  if (around.length > 0) return around;
  const start = occurrenceToLink(series, now);
  return [{ originalStart: start, startAt: originalStartToDate(start) }];
}
