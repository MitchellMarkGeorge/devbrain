import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { isId, type EventId, type TaskId, type TimeBlockId } from '@common/ids';
import { TaskStatus, type OriginalStart } from '@common/types';
import { Check, Meeting, Notes, Place, Scheduled, Time } from '@renderer/components/ui/icons';
import { tabLeaves } from '@renderer/components/lib/tabbable';
import {
  Button,
  CalendarCard,
  CalendarCardRow,
  ColourBar,
  Popover,
  PopoverContent,
  PriorityIcon,
  PRIORITY_LABELS,
  ProviderLogo,
  StatusIcon,
  SwatchDot,
  isSynced,
  TASK_STATUS_LABELS,
  dueTone,
  durationText,
  eventCountdown,
  providerOf,
  repeatLabel,
  resolveColor,
  useFormat,
  type Format,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useEventActions } from '../../hooks/use-event-actions';
import { listedTask } from '@renderer/features/tasks/api/queries';
import { useTaskActions } from '@renderer/features/tasks/hooks/use-task-actions';
import { useScheduleTime } from '@renderer/features/tasks/hooks/use-schedule-time';
import { listedEvent } from '../../api/queries';

/**
 * What a card is open on: an event's occurrence as it was clicked, or a task (from its pill, the
 * time scheduled for it, or a row of "To schedule"), with the element it opens beside.
 */
export type CardTarget =
  | {
      kind: 'event';
      id: EventId;
      /** the occurrence clicked: where it is drawn */
      start: Date;
      end: Date;
      allDay: boolean;
      /** a series' occurrence: the original start that names it */
      originalStart?: OriginalStart;
      anchor: Element;
    }
  | {
      kind: 'task';
      id: TaskId;
      /** what Open shows, when not the task: the time scheduled for it that was clicked */
      sheetId?: TaskId | TimeBlockId;
      anchor: Element;
    };

export interface CalendarItemCardProps {
  target: CardTarget | null;
  /**
   * what the card stays inside: the calendar's panel, so it flips to the block's other side
   * rather than covering a docked sheet
   */
  boundary?: Element | null;
  /** the card's Open ("Open ↵", or ↵): the item's sheet */
  onOpen: (target: CardTarget) => void;
  onClose: () => void;
}

/**
 * The card a click on the calendar opens beside what was clicked (Proposals/Quiet/Calendar, "an
 * event's card", "a task's card"): a `CalendarCard` in a `Popover` anchored to the block. A look,
 * not a sheet: it has no URL param and no history entry. Esc or a click elsewhere closes it, and
 * so does Tab out of it, back to the block; Open, or ↵ while it has focus, shows the item's sheet.
 */
export function CalendarItemCard({ target, boundary, onOpen, onClose }: CalendarItemCardProps) {
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // the item last shown: drawn still while the card animates out once `target` is null (the
  // popover unmounts it when that ends)
  const [shown, setShown] = useState(target);
  if (target !== null && target !== shown) setShown(target);
  const open = () => target && onOpen(target);
  // ↵ on the card itself (not on one of its buttons, which act on their own)
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && event.target === card.current) {
      event.preventDefault();
      open();
    }
  };
  // Tab out of the card (past its last button, or back past its first) closes it and puts focus
  // back on the block it opened from: it has no trigger, so focus would land at the window's top
  // and leave it open over the grid
  const onTabOut = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || event.defaultPrevented || !target) return;
    const popup = event.currentTarget;
    if (!popup.contains(event.target as Node)) return;
    if (!tabLeaves(popup, event.target as Element, event.shiftKey)) return;
    const anchor = target.anchor;
    if (!(anchor instanceof HTMLElement) || !anchor.isConnected) return;
    event.preventDefault();
    onClose();
    anchor.focus();
  };
  return (
    <Popover open={target !== null} onOpenChange={(next) => !next && onClose()} modal={false}>
      {shown && (
        <PopoverContent
          key={`${shown.kind}:${shown.id}:${shown.kind === 'event' ? shown.start.getTime() : ''}`}
          anchor={shown.anchor}
          size="auto"
          side="right"
          align="start"
          sideOffset={8}
          collisionBoundary={boundary ?? undefined}
          initialFocus={card}
          onKeyDown={onTabOut}
          // named by the item's title; "Event" or "Task" until it has loaded
          aria-labelledby={titleId}
          aria-label={shown.kind === 'event' ? 'Event' : 'Task'}
          data-testid="calendar-card"
        >
          {shown.kind === 'event' ? (
            <EventCardContent
              cardRef={card}
              titleId={titleId}
              target={shown}
              onOpen={open}
              onClose={onClose}
              onKeyDown={onKeyDown}
            />
          ) : (
            <TaskCardContent
              cardRef={card}
              titleId={titleId}
              id={shown.id}
              block={
                shown.sheetId && isId('timeBlock', shown.sheetId)
                  ? (shown.sheetId as TimeBlockId)
                  : undefined
              }
              onOpen={open}
              onClose={onClose}
              onKeyDown={onKeyDown}
            />
          )}
        </PopoverContent>
      )}
    </Popover>
  );
}

interface ContentProps {
  cardRef: Ref<HTMLDivElement>;
  /** the title's id, which names the popover */
  titleId: string;
  onOpen: () => void;
  onClose: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

/** "Today", "Tomorrow", "Yesterday", else "Thu, Jun 25". */
function dayLabel(day: Date, now: Date): string {
  const days = Math.round(
    DateTime.fromJSDate(day).startOf('day').diff(DateTime.fromJSDate(now).startOf('day'), 'days')
      .days,
  );
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return DateTime.fromJSDate(day).toFormat('ccc, LLL d');
}

/** "Today, 10:30 AM – 11:00 AM", or "Thu, Jun 25" for an all-day event. */
function whenText(start: Date, end: Date, allDay: boolean, format: Format): string {
  const day = dayLabel(start, format.now);
  if (allDay) return day;
  return `${day}, ${format.formatTime(start)} – ${format.formatTime(end)}`;
}

/**
 * An event's card: its colour bar and title; when, how soon (in the today colour while it is
 * today) and whether it repeats; its calendar, place, task and note; Join when it has a link.
 */
function EventCardContent({
  cardRef,
  titleId,
  target,
  onOpen,
  onClose,
  onKeyDown,
}: ContentProps & { target: Extract<CardTarget, { kind: 'event' }> }) {
  const format = useFormat('minute');
  const queryClient = useQueryClient();
  const event = useQuery({
    ...trpc.events.get.queryOptions({ id: target.id }),
    placeholderData: () => listedEvent(queryClient, target.id),
  }).data;
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  // the task and the note of the instance clicked, as its sheet reads them
  const instance = { eventId: target.id, originalStart: target.originalStart };
  const task = useQuery(
    trpc.tasks.list.queryOptions({
      filter: { eventId: instance.eventId, eventOriginalStart: instance.originalStart },
      limit: 50,
    }),
  ).data?.items;
  const note = useQuery(
    trpc.notes.list.queryOptions({
      filter: {
        linkedEventId: instance.eventId,
        linkedEventOriginalStart: instance.originalStart,
      },
      limit: 1,
    }),
  ).data?.items[0];
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const actions = useEventActions();
  if (!event) return null;

  const calendar = calendars.find((c) => c.id === event.calendarId);
  const color = resolveColor(event.color) ?? resolveColor(calendar?.color, 'green');
  const occurrence = { startAt: target.start, endAt: target.end, allDay: target.allDay };
  const countdown = eventCountdown(occurrence, format);
  const repeats = repeatLabel(event.recurrenceRule, 'long');
  const ended = target.end <= format.now;
  return (
    <CalendarCard
      ref={cardRef}
      titleId={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      glyph={<ColourBar color={color} height={16} />}
      title={event.title}
      when={
        <>
          {whenText(target.start, target.end, target.allDay, format)}
          {!ended && (
            <>
              {' · '}
              {countdown.tone ? <b>{countdown.text}</b> : countdown.text}
            </>
          )}
          {repeats && ` · ${repeats}`}
        </>
      }
      actions={
        event.meetingUrl && (
          <Button size="sm" icon={Meeting} onClick={() => openUrl({ url: event.meetingUrl! })}>
            Join
          </Button>
        )
      }
      onOpen={onOpen}
      onClose={onClose}
      // as the sheet's Delete event: asked first, and for a series' occurrence which of it. A
      // synced event is its provider's, and stays
      onDelete={
        event.external
          ? undefined
          : () => {
              onClose();
              void actions.remove({ event, occurrenceStart: target.originalStart });
            }
      }
      deleteLabel="Delete event"
    >
      {calendar && (
        <CalendarCardRow icon={<SwatchDot color={calendar.color ?? 'green'} />}>
          {calendar.name}
        </CalendarCardRow>
      )}
      {event.location && <CalendarCardRow icon={Place}>{event.location}</CalendarCardRow>}
      {task?.[0] && (
        <CalendarCardRow icon={<StatusIcon status={task[0].status} size={14} />}>
          {task[0].title}
          {task.length > 1 && ` and ${task.length - 1} more`}
        </CalendarCardRow>
      )}
      {note && <CalendarCardRow icon={Notes}>{note.title}</CalendarCardRow>}
    </CalendarCard>
  );
}

/** The minutes from `start` to `end`. */
const minutesOf = (block: { startAt: Date; endAt: Date }) =>
  Math.round((block.endAt.getTime() - block.startAt.getTime()) / 60_000);

/**
 * A task's card: its status and title; its status, due date and the time scheduled from now on;
 * its key, project, priority and the stretches blocked for it; Mark done (not on a synced task),
 * Schedule and Open.
 */
function TaskCardContent({
  cardRef,
  titleId,
  id,
  block,
  onOpen,
  onClose,
  onKeyDown,
}: ContentProps & {
  id: TaskId;
  /** the time scheduled for it that was clicked: the trash unschedules it */
  block?: TimeBlockId;
}) {
  const format = useFormat('minute');
  const queryClient = useQueryClient();
  const task = useQuery({
    ...trpc.tasks.get.queryOptions({ id }),
    placeholderData: () => listedTask(queryClient, id),
  }).data;
  const project = useQuery({
    ...trpc.projects.get.queryOptions({ id: task?.projectId ?? ('prj_none' as never) }),
    enabled: task?.projectId != null,
  }).data;
  const blocks = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: id })).data ?? [];
  const actions = useTaskActions();
  const scheduleTime = useScheduleTime();
  const showUnscheduleError = useMutationErrorToast('Couldn’t unschedule the time');
  if (!task) return null;

  const closed = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const coming = blocks
    .filter((block) => block.endAt > format.now)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const scheduled = coming.reduce((sum, block) => sum + minutesOf(block), 0);
  const due = task.dueDate && format.formatDue(task.dueDate);
  // as every due date: overdue in red, today in the today colour
  const tone = dueTone(task.status, task.dueDate, format.now);
  const key = task.external?.key;
  const provider = task.external && providerOf(task.external);
  const times = coming
    .slice(0, 2)
    .map(
      (block) =>
        `${DateTime.fromJSDate(block.startAt).toFormat('ccc')} ${format.formatTime(block.startAt)} – ${format.formatTime(block.endAt)}`,
    )
    .join(', ');
  return (
    <CalendarCard
      ref={cardRef}
      titleId={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      glyph={<StatusIcon status={task.status} size={14} />}
      title={task.title}
      when={
        <>
          {TASK_STATUS_LABELS[task.status]}
          {due && (
            <>
              {' · Due '}
              {tone ? <b data-tone={tone}>{lower(due)}</b> : lower(due)}
            </>
          )}
          {scheduled > 0 && ` · ${durationText(scheduled)} scheduled`}
        </>
      }
      actions={
        <>
          {/* a synced task's status is its provider's: setting it here always fails */}
          {!closed && !isSynced(task) && (
            <Button
              size="sm"
              icon={Check}
              onClick={() => {
                onClose();
                actions.setStatus([task], TaskStatus.COMPLETED);
              }}
            >
              Mark done
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={Scheduled}
            onClick={() => {
              onClose();
              scheduleTime(task.id, coming[0]?.startAt);
            }}
          >
            Schedule
          </Button>
        </>
      }
      onOpen={onOpen}
      onClose={onClose}
      // the time clicked, not the task: the task and its other times stay
      onDelete={
        block
          ? () => {
              onClose();
              ipc.timeBlocks.delete.mutate({ id: block }).catch(showUnscheduleError);
            }
          : undefined
      }
      deleteLabel="Unschedule"
    >
      {key && provider && (
        <CalendarCardRow icon={<ProviderLogo provider={provider} size={14} />}>
          {key}
        </CalendarCardRow>
      )}
      {project && (
        <CalendarCardRow icon={<SwatchDot color={project.color ?? 'blue'} />}>
          {project.title}
        </CalendarCardRow>
      )}
      <CalendarCardRow icon={<PriorityIcon priority={task.priority} size={14} />}>
        {PRIORITY_LABELS[task.priority]}
      </CalendarCardRow>
      {times && (
        <CalendarCardRow icon={Time}>
          {times}
          {coming.length > 2 && ` +${coming.length - 2} more`}
        </CalendarCardRow>
      )}
    </CalendarCard>
  );
}

// a relative day mid-sentence: "Due tomorrow", "Due in 3 days"; a date ("Oct 26") keeps its case
const lower = (text: string) => (/^[A-Z][a-z]{2} \d/.test(text) ? text : text.toLowerCase());
