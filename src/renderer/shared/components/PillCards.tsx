import { useCallback, type ReactNode } from 'react';
import {
  noop,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { Copy, Open, Meeting } from '@renderer/components/ui/icons';
import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import type { ExternalRef, OriginalStart } from '@common/types';
import {
  Button,
  EntityHoverCardContent,
  EntityHoverCardPlaceholder,
  PillHoverCardsProvider,
  PROVIDER_LABELS,
  providerOf,
  toast,
  type PillTarget,
} from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

// The hover cards of the pills in rows and cards (TaskRow, NoteRow, BoardCard, NoteCard): each
// loads its item through the route that reads one (`projects.get` and `projects.stats`,
// `tasks.get`, `notes.get`, `events.get`; a subtask count `tasks.get` and `tasks.subtasks`; a
// scheduled pill `timeBlocks.listForTask`) once a pill is pointed at, so a card opened 400ms later
// is drawn. The query invalidator refetches them when core reports a change.

// not again while what was loaded is a few seconds old: a change to it refetches it anyway
const PREFETCH_STALE_MS = 10_000;

/**
 * Starts the reads a pill's card makes, as the pill is pointed at; the card is drawn from them. A
 * failed read is the card's to show (its own query reads again), not the prefetch's.
 */
function prefetch(api: WorkspaceApi, queryClient: QueryClient, target: PillTarget) {
  const staleTime = PREFETCH_STALE_MS;
  switch (target.type) {
    case 'project':
      queryClient
        .query({ ...api.trpc.projects.get.queryOptions({ id: target.id }), staleTime })
        .catch(noop);
      queryClient
        .query({ ...api.trpc.projects.stats.queryOptions({ id: target.id }), staleTime })
        .catch(noop);
      return;
    case 'task':
      queryClient
        .query({ ...api.trpc.tasks.get.queryOptions({ id: target.id }), staleTime })
        .catch(noop);
      return;
    // the task's count, from tasks.get, over its subtasks
    case 'subtasks':
      queryClient
        .query({ ...api.trpc.tasks.get.queryOptions({ id: target.id }), staleTime })
        .catch(noop);
      queryClient.query({ ...subtasksCardQuery(api, target.id), staleTime }).catch(noop);
      return;
    case 'scheduled':
      queryClient
        .query({
          ...api.trpc.timeBlocks.listForTask.queryOptions({ taskId: target.id }),
          staleTime,
        })
        .catch(noop);
      return;
    case 'note':
      queryClient
        .query({ ...api.trpc.notes.get.queryOptions({ id: target.id }), staleTime })
        .catch(noop);
      return;
    case 'event':
      queryClient
        .query({ ...eventCardQuery(api, target.id, target.originalStart), staleTime })
        .catch(noop);
      return;
    case 'source':
      return;
  }
}

// a subtask card's subtasks: one page of `tasks.subtasks`, as many as a task usually has
function subtasksCardQuery({ trpc }: WorkspaceApi, id: TaskId) {
  return trpc.tasks.subtasks.queryOptions({ id, limit: 100 });
}

// a card whose item could not be read (deleted since the list loaded): its name and why
const GONE = 'No longer available';

function ProjectCard({ id, title }: { id: ProjectId; title: string }) {
  const { trpc } = useWorkspaceApi();
  const project = useQuery(trpc.projects.get.queryOptions({ id }));
  const stats = useQuery(trpc.projects.stats.queryOptions({ id }));
  if (project.isError) return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  if (!project.data || stats.isPending) return <EntityHoverCardPlaceholder title={title} />;
  return (
    <EntityHoverCardContent entity={{ type: 'project', ...project.data, stats: stats.data }} />
  );
}

function TaskCard({ id, title }: { id: TaskId; title: string }) {
  const { trpc } = useWorkspaceApi();
  const task = useQuery(trpc.tasks.get.queryOptions({ id }));
  if (task.isError) return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  if (!task.data) return <EntityHoverCardPlaceholder title={title} />;
  return <EntityHoverCardContent entity={{ type: 'task', ...task.data }} />;
}

function NoteCard({ id, title }: { id: NoteId; title: string }) {
  const { trpc } = useWorkspaceApi();
  const note = useQuery(trpc.notes.get.queryOptions({ id }));
  if (note.isError) return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  if (!note.data) return <EntityHoverCardPlaceholder title={title} />;
  return (
    <EntityHoverCardContent
      entity={{ type: 'note', ...note.data, title: note.data.title || 'Untitled' }}
    />
  );
}

// an event card's event: the instance a link names (`events.getInstance`), so a meeting of a
// series shows that meeting's day and times
function eventCardQuery(
  { trpc }: WorkspaceApi,
  id: EventId,
  originalStart: OriginalStart | null | undefined,
) {
  return trpc.events.getInstance.queryOptions({
    eventId: id,
    originalStart: originalStart ?? undefined,
  });
}

function EventCard({
  id,
  title,
  originalStart,
}: {
  id: EventId;
  title: string;
  originalStart?: OriginalStart | null;
}) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const instance = useQuery(eventCardQuery(api, id, originalStart));
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  if (instance.isError) return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  if (!instance.data) return <EntityHoverCardPlaceholder title={title} />;
  const { event, start, end } = instance.data;
  const { meetingUrl } = event;
  return (
    <EntityHoverCardContent
      entity={{ type: 'event', ...event, startAt: start, endAt: end }}
      actions={
        meetingUrl && (
          <Button size="sm" icon={Meeting} onClick={() => openUrl({ url: meetingUrl })}>
            Join
          </Button>
        )
      }
    />
  );
}

function SourceCard({ title, external }: { title: string; external: ExternalRef }) {
  const { trpc } = useWorkspaceApi();
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const provider = providerOf(external);
  const name = provider ? PROVIDER_LABELS[provider] : 'the provider';
  return (
    <EntityHoverCardContent
      entity={{ type: 'source', title, external }}
      actions={
        <>
          <Button size="sm" icon={Open} onClick={() => openUrl({ url: external.url })}>
            Open in {name}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={Copy}
            onClick={() =>
              navigator.clipboard.writeText(external.url).then(
                () => toast({ tone: 'success', title: 'Copied URL' }),
                () => toast({ tone: 'error', title: "Couldn't copy the URL" }),
              )
            }
          >
            Copy URL
          </Button>
        </>
      }
    />
  );
}

function SubtasksCard({ id, title }: { id: TaskId; title: string }) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const task = useQuery(trpc.tasks.get.queryOptions({ id }));
  const subtasks = useQuery(subtasksCardQuery(api, id));
  if (task.isError || subtasks.isError) {
    return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  }
  const progress = task.data?.subtaskProgress;
  if (!progress || !subtasks.data) return <EntityHoverCardPlaceholder title={title} />;
  return (
    <EntityHoverCardContent
      entity={{ type: 'subtasks', subtaskProgress: progress, subtasks: subtasks.data.items }}
    />
  );
}

function ScheduledCard({ id, title }: { id: TaskId; title: string }) {
  const { trpc } = useWorkspaceApi();
  const times = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: id }));
  if (times.isError) return <EntityHoverCardPlaceholder title={title} message={GONE} />;
  if (!times.data) return <EntityHoverCardPlaceholder title={title} />;
  return <EntityHoverCardContent entity={{ type: 'scheduled', times: times.data }} />;
}

function PillCard({ target }: { target: PillTarget }) {
  switch (target.type) {
    case 'project':
      return <ProjectCard id={target.id} title={target.title} />;
    case 'task':
      return <TaskCard id={target.id} title={target.title} />;
    case 'note':
      return <NoteCard id={target.id} title={target.title || 'Untitled'} />;
    case 'event':
      return <EventCard id={target.id} title={target.title} originalStart={target.originalStart} />;
    case 'subtasks':
      return <SubtasksCard id={target.id} title={target.title} />;
    case 'scheduled':
      return <ScheduledCard id={target.id} title={target.title} />;
    case 'source':
      return <SourceCard title={target.title} external={target.external} />;
  }
}

const renderCard = (target: PillTarget) => <PillCard target={target} />;

/**
 * Gives the pills of every row and card inside it their hover cards, loading each item as its pill
 * is pointed at. The workspace layout puts it around the pages.
 */
export function PillCardsProvider({ children }: { children: ReactNode }) {
  const api = useWorkspaceApi();
  const queryClient = useQueryClient();
  const onPrepare = useCallback(
    (target: PillTarget) => prefetch(api, queryClient, target),
    [api, queryClient],
  );
  return (
    <PillHoverCardsProvider renderCard={renderCard} onPrepare={onPrepare}>
      {children}
    </PillHoverCardsProvider>
  );
}
