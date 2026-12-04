import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { toDateString } from '@common/dates';
import { useMemo } from 'react';
import { hexColorSchema } from '@common/color';
import type { NoteId, ProjectId } from '@common/ids';
import type { Event, MentionSourceId, SearchResult } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import type { EditorEntity, EditorHost, MentionType } from '@renderer/editor/types';
import { linkEventsQuery } from '../api/events';
import { linkRange, occurrencesToPick } from '../lib/calendar/link-occurrences';
import { occurrenceToLink } from '@common/occurrences';
import { instanceStart } from '@common/all-day';
import { useFormat } from '@renderer/components';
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
  // the "@" menu's quiet text on the right, in the app's date format
  const { formatDate, formatRelative } = useFormat();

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
                    ? formatRelative(result.entity.updatedAt)
                    : undefined,
                },
              ];
            default:
              return [entity];
          }
        });
      },
      // core checks the URL again and opens only http and https
      onOpenUrl: (url: string) => openUrl({ url }),
      async createTask(title: string): Promise<EditorEntity | null> {
        try {
          const settings = await queryClient.query(trpc.settings.get.queryOptions());
          const task = await ipc.tasks.create.mutate({
            title,
            priority: settings.tasks.defaultPriority,
            dueDate: dayOf(defaultDueDate(settings.tasks.defaultDueDate, new Date())),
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
    [
      queryClient,
      openUrl,
      showError,
      ownerId,
      projectId,
      linkedNoteId,
      openNewTaskDialog,
      formatDate,
      formatRelative,
    ],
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
): { originalStart: Date; startAt: Date }[] {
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
  // drawn at its day's local midnight when all-day: its original start is the day's name
  return [{ originalStart: start, startAt: instanceStart(series, start) }];
}

// a picked date as the day core stores, or none
function dayOf(date: Date | null): string | null {
  return date && toDateString(date);
}
