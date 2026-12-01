import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { useMemo } from 'react';
import { hexColorSchema } from '@common/color';
import type { EventId, NoteId, ProjectId } from '@common/ids';
import type { Event, MentionSourceId, SearchResult } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import type { EditorEntity, EditorHost, MentionType } from '@renderer/editor/types';
import { linkEventsQuery } from '../api/events';
import { linkRange, occurrencesToPick } from '../lib/calendar/link-occurrences';
import { useMutationErrorToast } from '../lib/mutation-errors';
import { defaultDueDate } from '../lib/task-defaults';

/**
 * Where a task made from an editor's text goes: the project of the page it was written on, and
 * the note it was written in (`tasks.linkedNoteId`, so the note lists it).
 */
export interface NewTaskOptions {
  projectId?: ProjectId | null;
  linkedNoteId?: NoteId;
}

/**
 * Opens the New task dialog for an editor's "/task", filled in with the editor's project and note
 * and, when the line had text, that text as the title. A page passes the tasks feature's
 * `useCreateTask()`, which `shared` doesn't import.
 */
export type OpenNewTaskDialog = (options: {
  defaults: NewTaskOptions & { title?: string };
}) => void;

/**
 * The editor host's "@" search over the open workspace, opening links and Turn into task, for
 * WorkspaceRichTextEditor (../components), which adds onOpenEntity from the router. A task made
 * from text takes the settings' default priority and due date, as the New task dialog does, and
 * `newTaskOptions`'s project and note. "/task" opens the New task dialog through
 * `openNewTaskDialog`, with the same project and note; without one there is no "/task".
 * `ownerId` is the item whose text the editor holds: "@" never offers it, as an item can't mention
 * itself (core ignores such a link too).
 */
export function useWorkspaceEditorHost({
  ownerId,
  newTaskOptions = {},
  openNewTaskDialog,
}: {
  ownerId: MentionSourceId;
  newTaskOptions?: NewTaskOptions;
  openNewTaskDialog?: OpenNewTaskDialog;
}): Pick<EditorHost, 'searchEntities' | 'onOpenUrl' | 'createTask' | 'openNewTask'> {
  const queryClient = useQueryClient();
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const showError = useMutationErrorToast('Couldn’t create the task');
  const { projectId, linkedNoteId } = newTaskOptions;

  return useMemo(
    () => ({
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
        const entities = results
          .filter((result) => result.entity.id !== ownerId)
          .map((result) => ({ result, entity: toEditorEntity(result) }));
        // a repeating event comes with its occurrences around now, to mention one of them
        const repeating = entities.some(
          ({ result }) => result.entityType === 'event' && result.entity.recurrenceRule,
        );
        const now = new Date();
        const listed = repeating ? await linkEvents(queryClient, now) : [];
        return entities.flatMap(({ result, entity }) =>
          result.entityType === 'event' && result.entity.recurrenceRule
            ? [
                entity,
                ...occurrencesAround(listed, result.entity.id, now).map((at) => ({
                  ...entity,
                  ...at,
                })),
              ]
            : [entity],
        );
      },
      // core checks the URL again and opens only http and https
      onOpenUrl: (url: string) => openUrl({ url }),
      async createTask(title: string): Promise<EditorEntity | null> {
        try {
          const settings = await queryClient.query(trpc.settings.get.queryOptions());
          const task = await ipc.tasks.create.mutate({
            title,
            priority: settings.tasks.defaultPriority,
            dueDate: defaultDueDate(settings.tasks.defaultDueDate, new Date()),
            projectId: projectId ?? undefined,
            linkedNoteId,
          });
          return { type: 'task', id: task.id, title: task.title, status: task.status };
        } catch (error) {
          showError(error);
          return null;
        }
      },
      openNewTask: openNewTaskDialog
        ? (title?: string) => openNewTaskDialog({ defaults: { title, projectId, linkedNoteId } })
        : undefined,
    }),
    [queryClient, openUrl, showError, ownerId, projectId, linkedNoteId, openNewTaskDialog],
  );
}

/**
 * A search result as the "@" menu's entity, read from the entity it found: its title, a task's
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
    title: entity.title,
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
 * The occurrences of a series the "@" menu offers under it (docs/calendar/occurrence-links.md,
 * "Mentions"): its next, counting today's, then the one before it, as the link pickers list them
 * (`occurrencesToPick`: an override at its own time, a cancelled one left out). Each with its
 * original start and its day as the row shows it ("Tue, Jun 23"), with its year when not this one.
 */
export function occurrencesAround(
  events: readonly Event[],
  seriesId: EventId,
  now: Date,
): Pick<EditorEntity, 'originalStart' | 'startAt' | 'day'>[] {
  const today = DateTime.fromJSDate(now).startOf('day');
  const instances = occurrencesToPick(events, linkRange(now)).filter(
    (instance) => instance.link.linkedEventId === seriesId,
  );
  const next = instances.find((instance) => instance.start >= today.toJSDate());
  const before = instances.filter((instance) => instance.start < today.toJSDate()).at(-1);
  return [next, before]
    .filter((instance) => instance !== undefined)
    .map((instance) => {
      const start = DateTime.fromJSDate(instance.start);
      return {
        originalStart: instance.link.linkedEventOriginalStart,
        startAt: instance.start,
        day: start.toFormat(start.year === today.year ? 'ccc, LLL d' : 'ccc, LLL d, yyyy'),
      };
    });
}
