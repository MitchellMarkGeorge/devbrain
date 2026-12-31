import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Repeat, Close, Open } from '@renderer/components/ui/icons';
import type { EventId } from '@common/ids';
import { type EventInstance, type Task, type OriginalStart } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityPill,
} from '@renderer/components';
import type { WorkspaceApi } from '@renderer/ipc';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { instanceSummary } from '@renderer/shared/lib/entities';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { listedEvent, listedNote } from '../../api/queries';
import { TaskLinkPicker, type TaskLink } from './TaskLinkPicker';
import { originalStartToDate, originalStartOf } from '@common/original-starts';
import { useSetTaskLink } from '../../hooks/use-task-link';

// an event a picker listed, as the instance a link to it names, to draw while
// `events.getInstance` loads: a series at the meeting picked
function listedInstance(
  api: WorkspaceApi,
  queryClient: QueryClient,
  id: EventId,
  originalStart: OriginalStart | null,
): EventInstance | undefined {
  const event = listedEvent(api, queryClient, id);
  if (!event) return undefined;
  // the time it is shown at: an all-day one from the start of its day here
  const start = originalStartToDate(
    (event.recurrenceRule && originalStart) || originalStartOf(event),
  );
  const length =
    originalStartToDate(event.endDate ?? event.endAt).getTime() -
    originalStartToDate(originalStartOf(event)).getTime();
  const end = new Date(start.getTime() + length);
  return { event, start, end, cancelled: false };
}

// the linked event or note, as a pill opening a menu: open it, change it, remove it
export function LinkPill({
  task,
  onOpen,
  prefix,
  menu = false,
  changing: changingProp,
  onChangingChange,
}: {
  task: Task;
  /**
   * `true` (a sheet, which has no "…" menu): a click opens a menu (Open, Change, Remove). `false`
   * (a page): a click opens the item, and the page's "…" menu changes it (`changing`)
   */
  menu?: boolean;
  /** the picker to change it, open: the page's "…" menu asked for it */
  changing?: boolean;
  onChangingChange?: (changing: boolean) => void;
  /** quiet words before it, among a page's links: "Linked to" */
  prefix?: ReactNode;
  /** opens the linked item: in the app's place for it by default (`useOpenEntity`) */
  onOpen?: (entity: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
}) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const setLink = useSetTaskLink(task);
  const queryClient = useQueryClient();
  const [ownChanging, setOwnChanging] = useState(false);
  const changing = changingProp ?? ownChanging;
  const setChanging = (next: boolean) => {
    setOwnChanging(next);
    onChangingChange?.(next);
  };
  // The one just picked, until its write settles: shown in the same render that closes the
  // picker (the cache's optimistic patch reaches the task a tick later), drawn from the picker's
  // list while it loads
  const [picked, setPicked] = useState<TaskLink | undefined>(undefined);
  const linkedEventId =
    picked === undefined
      ? task.linkedEventId
      : picked && 'linkedEventId' in picked
        ? picked.linkedEventId
        : null;
  const linkedEventOriginalStart =
    picked === undefined
      ? task.linkedEventOriginalStart
      : picked && 'linkedEventId' in picked
        ? (picked.linkedEventOriginalStart ?? null)
        : null;
  const linkedNoteId =
    picked === undefined
      ? task.linkedNoteId
      : picked && 'linkedNoteId' in picked
        ? picked.linkedNoteId
        : null;
  // the instance the link names: one meeting of a series, or a one-off
  const event = useQuery({
    ...eventInstanceQuery(api, {
      eventId: linkedEventId!,
      originalStart: linkedEventOriginalStart,
    }),
    enabled: linkedEventId !== null,
    placeholderData: () =>
      listedInstance(api, queryClient, linkedEventId!, linkedEventOriginalStart),
  });
  const eventLink = event.data && instanceSummary(event.data, linkedEventOriginalStart);
  const note = useQuery({
    ...trpc.notes.get.queryOptions({ id: linkedNoteId! }),
    enabled: linkedNoteId !== null,
    placeholderData: () => listedNote(api, queryClient, linkedNoteId!),
  });
  const open = () =>
    eventLink ? openEntity(eventLink) : note.data && openEntity({ id: note.data.id });
  const pill = eventLink ? (
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'event', ...eventLink }}
      onClick={menu ? undefined : open}
    />
  ) : note.data && note.data.archivedAt === null ? (
    // notes.get reads a note in the trash too; a link to one isn't shown, as before
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'note', title: note.data.title || 'Untitled' }}
      onClick={menu ? undefined : open}
    />
  ) : null;
  if (!pill) return null;
  const kind = eventLink ? 'event' : 'note';
  if (changing) {
    return (
      <TaskLinkPicker
        task={task}
        kinds={[kind]}
        open
        onOpenChange={(open) => !open && setChanging(false)}
        trigger={pill}
        onPick={(link) => {
          setChanging(false);
          setPicked(link);
          setLink(link).finally(() => setPicked(undefined));
        }}
      />
    );
  }
  if (!menu) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={open}>
          {kind === 'event' ? 'Open event' : 'Open note'}
        </DropdownMenuItem>
        <DropdownMenuItem icon={Repeat} onClick={() => setChanging(true)}>
          Change link…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Close} onClick={() => setLink(null)}>
          Remove link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
