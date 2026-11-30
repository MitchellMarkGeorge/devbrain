import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDays,
  CircleCheck,
  Clock,
  ExternalLink,
  MapPin,
  Repeat,
  Trash2,
  Video,
} from 'lucide-react';
import type { EventId } from '@common/ids';
import { occurrenceToOpen } from '@common/occurrences';
import { isOccurrenceStart, seriesRule } from '@common/recurrence';
import { EventResponse, LinkState, type Calendar, type Event } from '@common/types';
import {
  Button,
  DetailRow,
  DetailRows,
  EntityPill,
  GoogleCalendarLogo,
  Icon,
  ReadOnlyRow,
  resolveColor,
  SheetBody,
  SheetFooter,
  SheetDivider,
  SheetHeader,
  SheetItemTitle,
  Skeleton,
  Stack,
  SyncedBadge,
  Text,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { WorkspaceRichTextEditor } from '@renderer/shared/components/WorkspaceRichTextEditor';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { writeSaveToCache, useEditorAutosave } from '@renderer/shared/hooks/use-autosave';
import { dayText, useEventActions } from '@renderer/features/calendar/hooks/use-event-actions';
import {
  eventRefOf,
  seriesOccurrenceOf,
  type EventPatch,
  type EventTarget,
} from '@renderer/features/calendar/lib/occurrence';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { listedEvent } from '@renderer/features/calendar/api/queries';
import { meetingUrlOf } from '@renderer/features/calendar/components/create/CreateEventDialog';
import {
  CalendarPill,
  DayPill,
  RepeatPill,
  TimePill,
} from '@renderer/features/calendar/components/pickers';
import { repeatText } from '@renderer/features/calendar/lib/repeat';
import { EventCarriedTasks } from './EventCarriedTasks';
import { EventLinkedTasks, eventTasksQuery } from './EventLinkedTasks';
import { EventNoteSection, eventNoteQuery } from './EventNoteSection';
import type { SheetNavigation } from './types';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import {
  moveEnd,
  moveStart,
  moveToDay,
  shownTiming,
  zoneAbbreviation,
} from '@renderer/features/calendar/lib/timing';
import styles from './EventSheet.module.css';

export const RESPONSE_LABELS: Record<EventResponse, string> = {
  [EventResponse.ACCEPTED]: 'Going',
  [EventResponse.TENTATIVE]: 'Maybe',
  [EventResponse.DECLINED]: 'Not going',
  [EventResponse.NEEDS_ACTION]: 'Not answered',
};

export interface EventSheetProps {
  eventId: EventId;
  /** for an occurrence of a series: its original start (ISO, the calendar's `originalStart` param) */
  originalStart?: string;
  /** the sheet it is drawn in: to show a linked item in it, or close it */
  sheet: SheetNavigation;
}

/**
 * An event in the sheet beside the calendar (`?sheet=evt_…`, Figma `7175:30140`): the event's
 * detail view, as events have no page of their own, drawn in the page's `EntitySheet`. A local
 * event is edited in place; one of a series asks which occurrences each change applies to. A
 * synced (Google) event is read-only, with your response. Its note and its linked tasks open in
 * the same sheet, each a history entry of its own.
 *
 * A series is always shown at one occurrence, with that occurrence's note and tasks
 * (docs/calendar/occurrence-links.md): the URL's `originalStart`, or when it names none (a search result,
 * Recents, a mention of the series) its next occurrence, or its last once it has ended.
 */
export function EventSheet({ eventId, originalStart, sheet }: EventSheetProps) {
  const queryClient = useQueryClient();
  // a deleted event is gone for good: no retries, so a delete's refetch settles at once. Drawn at
  // once from the grid's own row while the event itself loads, so moving from one event to
  // another never flashes the skeleton
  const query = useQuery({
    ...trpc.events.get.queryOptions({ id: eventId }),
    retry: retryUnlessGone,
    placeholderData: () => listedEvent(queryClient, eventId),
  });
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  const { now } = useFormat('minute');
  const occurrenceStart = originalStart
    ? new Date(originalStart)
    : query.data?.recurrenceRule
      ? occurrenceToOpen(query.data, now)
      : undefined;

  // where the loaded event draws the sheet's footer (Delete event), under the body, which scrolls
  const [footer, setFooter] = useState<HTMLElement | null>(null);

  return (
    <>
      <SheetHeader>Event</SheetHeader>
      <SheetBody>
        {query.data ? (
          <EventSheetTarget
            key={`${query.data.id}@${occurrenceStart?.toISOString() ?? ''}`}
            event={query.data}
            occurrenceStart={occurrenceStart}
            calendars={calendars}
            sheet={sheet}
            footer={footer}
          />
        ) : query.isError ? (
          <Text tone="muted">
            {ipcErrorCode(query.error) === 'not_found'
              ? 'This event was deleted.'
              : 'This event couldn’t be loaded.'}
          </Text>
        ) : (
          <SheetSkeleton />
        )}
      </SheetBody>
      <div ref={setFooter} />
    </>
  );
}

function SheetSkeleton() {
  return (
    <Stack gap="3" aria-busy>
      <Skeleton height={20} width="70%" />
      <Skeleton height={16} width="50%" />
      <Skeleton height={16} width="60%" />
    </Stack>
  );
}

/**
 * The sheet's body for the instance shown: the event, or one occurrence of a series. An occurrence the
 * series passes over (in its `exdates`) is read as its link would be (`events.getInstance`): its
 * own row when it has one (a link names an occurrence by its series and start, so a URL may too), or
 * else an occurrence that was cancelled, kept for what links to it. So is a start a series'
 * rule no longer makes (its time or repeat changed since a mention named it), and one of a series
 * that stopped repeating other than the start it kept: core says it is no longer in the series
 * (`notInSeries`).
 */
function EventSheetTarget({
  event,
  occurrenceStart,
  calendars,
  sheet,
  footer,
}: {
  event: Event;
  occurrenceStart: Date | undefined;
  calendars: readonly Calendar[];
  sheet: SheetNavigation;
  footer: HTMLElement | null;
}) {
  const passedOver =
    event.recurrenceRule !== null &&
    occurrenceStart !== undefined &&
    (event.exdates ?? []).some((at) => at.getTime() === occurrenceStart.getTime());
  const unscheduled =
    !passedOver &&
    occurrenceStart !== undefined &&
    (event.recurrenceRule !== null
      ? !madeByRule(event, occurrenceStart)
      : // a series that stopped repeating, named by a start other than the one it kept
        event.seriesId === null &&
        event.originalStartAt !== null &&
        event.originalStartAt.getTime() !== occurrenceStart.getTime());
  const asked = passedOver || unscheduled;
  const instance = useQuery({
    ...eventInstanceQuery({ eventId: event.id, originalStart: occurrenceStart }),
    enabled: asked,
  });
  if (asked && !instance.data) {
    return instance.isError ? (
      <Text tone="muted">This event couldn’t be loaded.</Text>
    ) : (
      <SheetSkeleton />
    );
  }
  const row = instance.data && instance.data.event.id !== event.id ? instance.data.event : null;
  const shown = row ?? event;
  const notInSeries = asked && row === null && instance.data?.notInSeries === true;
  const cancelled =
    shown.external?.state === LinkState.REMOVED ||
    (asked && row === null && instance.data?.cancelled === true);
  return (
    <EventSheetBody
      target={row ? { event: row } : { event, occurrenceStart }}
      cancelled={cancelled}
      notInSeries={notInSeries}
      calendars={calendars}
      sheet={sheet}
      footer={footer}
    />
  );
}

// whether the series' rule makes an occurrence at `at`; a rule rrule can't read is taken to make it
function madeByRule(series: Event, at: Date): boolean {
  try {
    return isOccurrenceStart(seriesRule(series, series.recurrenceRule!), at);
  } catch {
    return true;
  }
}

function retryUnlessGone(failures: number, error: unknown): boolean {
  return ipcErrorCode(error) !== 'not_found' && failures < 3;
}

interface BodyProps {
  target: EventTarget;
  /** no longer on the calendar: removed by sync, or an occurrence its series cancelled */
  cancelled: boolean;
  /** with `cancelled`: an occurrence its series no longer has as its time or repeat changed */
  notInSeries: boolean;
  calendars: readonly Calendar[];
  sheet: SheetNavigation;
  /** the sheet's footer slot, under the body: Delete event is drawn into it */
  footer: HTMLElement | null;
}

/**
 * The sheet's body for a loaded event. A cancelled one is read-only, and says so in place of
 * adding a note or tasks; what was linked to it before is still listed.
 */
function EventSheetBody({ target, cancelled, notInSeries, calendars, sheet, footer }: BodyProps) {
  // another event in the sheet: the row an edit of one occurrence made, a new series
  const showEvent = (id: EventId, start?: Date) =>
    sheet.show(id, { originalStart: start?.toISOString() });
  const { event } = target;
  const calendar = calendars.find((c) => c.id === event.calendarId);
  const synced = event.external != null;
  const readOnly = synced || cancelled;
  const occurrence = seriesOccurrenceOf(target);
  const eventRef = eventRefOf(target);
  // an override repeats with its series: its rule is the series'
  const series = useQuery({
    ...trpc.events.get.queryOptions({ id: occurrence?.seriesId ?? event.id }),
    enabled: occurrence !== null && occurrence.seriesId !== event.id,
    retry: retryUnlessGone,
  }).data;
  // the series: the event itself, or an override's series once loaded
  const seriesEvent = event.recurrenceRule ? event : event.seriesId ? series : undefined;
  const rule = event.seriesId ? (series?.recurrenceRule ?? null) : event.recurrenceRule;
  const ruleStart = event.seriesId ? (series?.startAt ?? event.startAt) : event.startAt;
  const shown = shownTiming(event, occurrence);
  const { formatTime } = useFormat();
  const actions = useEventActions();

  const edit = (patch: EventPatch, summary?: string) =>
    actions.edit(target, patch, {
      summary,
      onSaved: (saved, scope) => {
        if (saved.id !== event.id) {
          showEvent(saved.id, saved.recurrenceRule ? saved.startAt : undefined);
        } else if (scope === 'all' && target.occurrenceStart && patch.startAt) {
          // the occurrence shown moved with the series
          showEvent(event.id, patch.startAt);
        }
      },
    });
  const timeSummary = (patch: EventPatch) =>
    patch.startAt || patch.endAt
      ? `${formatTime(patch.startAt ?? shown.start)} – ${formatTime(patch.endAt ?? shown.end)}`
      : undefined;

  // the event's own colour, or else its calendar's (the event is read with it)
  const barColor =
    resolveColor(event.color) ?? resolveColor(event.calendarColor ?? calendar?.color, 'blue');
  const zone = zoneAbbreviation(shown.start);
  // what is under the description is drawn in one go, once its note, tasks and mentions are all
  // read (or failed): each section drawn as its own answer came would move the ones under it
  const sectionsRead = useQueries({
    queries: [
      eventNoteQuery(eventRef),
      eventTasksQuery(eventRef),
      mentionsQuery(eventRef.eventId, eventRef.originalStart),
    ],
    combine: (results) => results.every((result) => !result.isPending),
  });

  return (
    <>
      <SheetTitle
        event={event}
        readOnly={readOnly}
        barColor={barColor}
        onRename={(title) => edit({ title })}
      />
      {synced && (
        <SyncedBadge logo={<GoogleCalendarLogo size={16} />} detail={calendar?.name}>
          Google Calendar
        </SyncedBadge>
      )}
      <DetailRows>
        {readOnly ? (
          <>
            <ReadOnlyRow label="Date" glyph={CalendarDays}>
              {dayText(shown.start)}
            </ReadOnlyRow>
            <ReadOnlyRow label="Time" glyph={Clock}>
              {shown.allDay
                ? 'All day'
                : `${formatTime(shown.start)} – ${formatTime(shown.end)} (${zone})`}
            </ReadOnlyRow>
            {rule && (
              <ReadOnlyRow label="Repeats" glyph={Repeat}>
                {repeatText(rule, ruleStart)}
              </ReadOnlyRow>
            )}
            {calendar && (
              <ReadOnlyRow
                label="Calendar"
                glyph={<CalendarBar color={resolveColor(calendar.color, 'blue')} />}
              >
                {calendar.name}
              </ReadOnlyRow>
            )}
            {event.location && (
              <ReadOnlyRow label="Location" glyph={MapPin}>
                {event.location}
              </ReadOnlyRow>
            )}
            <MeetingRow url={event.meetingUrl} />
            {event.response && (
              <ReadOnlyRow label="Response" glyph={CircleCheck}>
                {RESPONSE_LABELS[event.response]}
              </ReadOnlyRow>
            )}
          </>
        ) : (
          <>
            <DetailRow label="Date">
              <DayPill
                withGlyph
                value={shown.start}
                onChange={(day) => edit(moveToDay(shown, day), dayText(day))}
              />
            </DetailRow>
            <DetailRow label="Time">
              {shown.allDay ? (
                <EntityPill glyph={Clock}>All day</EntityPill>
              ) : (
                <>
                  <TimePill
                    label="Start time"
                    value={shown.start}
                    onChange={(time) => {
                      const patch = moveStart(shown, time);
                      edit(patch, timeSummary(patch));
                    }}
                  />
                  <Icon icon={ArrowRight} size={12} className={styles.arrow} />
                  <TimePill
                    label="End time"
                    value={shown.end}
                    onChange={(time) => {
                      const patch = moveEnd(shown, time);
                      if (patch) edit(patch, timeSummary(patch));
                    }}
                  />
                  <span className={styles.zone}>{zone}</span>
                </>
              )}
            </DetailRow>
            <DetailRow label="Repeats">
              <RepeatPill
                withGlyph
                rule={rule}
                start={ruleStart}
                onChange={(recurrenceRule) => edit({ recurrenceRule })}
              />
            </DetailRow>
            <DetailRow label="Calendar">
              <CalendarPill
                value={event.calendarId}
                calendars={calendars}
                onChange={(calendarId) => edit({ calendarId })}
              />
            </DetailRow>
            <DetailRow label="Location">
              <InlineText
                label="Location"
                glyph={MapPin}
                value={event.location ?? ''}
                placeholder="Add location"
                onSave={(location) => edit({ location })}
              />
            </DetailRow>
            <DetailRow label="Meeting">
              <InlineText
                label="Meeting link"
                glyph={Video}
                value={(event.meetingUrl ?? '').replace(/^https:\/\//, '')}
                placeholder="Add meeting link"
                valid={(text) => meetingUrlOf(text) !== null}
                onSave={(text) => {
                  const url = meetingUrlOf(text);
                  if (url) edit({ meetingUrl: url });
                }}
              />
              {event.meetingUrl && <JoinButton url={event.meetingUrl} />}
            </DetailRow>
          </>
        )}
      </DetailRows>
      {synced && event.external && (
        <SyncHint
          lastSyncedAt={event.external.lastSyncedAt}
          url={event.external.url}
          responds={event.response != null}
        />
      )}
      <SheetDivider />
      <EventDescription
        event={event}
        editable={!readOnly}
        series={occurrence !== null}
        onSave={(description) => edit({ description })}
      />
      {cancelled && (
        <Text size="sm" tone="subtle" data-testid="event-cancelled">
          {notInSeries
            ? "This meeting is unscheduled: the event's time or repeat changed."
            : occurrence
              ? 'This meeting was cancelled.'
              : 'This event was cancelled.'}
        </Text>
      )}
      {sectionsRead && (
        <>
          <EventNoteSection event={event} eventRef={eventRef} readOnly={cancelled} sheet={sheet} />
          <EventLinkedTasks
            eventRef={eventRef}
            readOnly={cancelled}
            carried={
              occurrence && seriesEvent && !cancelled ? (
                <EventCarriedTasks
                  series={seriesEvent}
                  occurrence={occurrence}
                  onOpenOccurrence={(start) => showEvent(seriesEvent.id, start)}
                />
              ) : null
            }
            onOpenTask={(id) => sheet.show(id)}
          />
          {/* an occurrence's: what mentions it and what mentions its series */}
          <ItemMentionsSection targetId={eventRef.eventId} originalStart={eventRef.originalStart} />
        </>
      )}
      {/* in the sheet's footer, in view however long the event's sheet is */}
      {!readOnly &&
        footer &&
        createPortal(
          <SheetFooter>
            <Button
              size="sm"
              variant="destructive-ghost"
              icon={Trash2}
              // gone for good: its entry is replaced, so Back doesn't return to a deleted event
              onClick={() => actions.remove(target, () => sheet.close({ replace: true }))}
            >
              Delete event
            </Button>
          </SheetFooter>,
          footer,
        )}
    </>
  );
}

// the title, editable in place for a local event: saved on Enter or when it loses focus
function SheetTitle({
  event,
  readOnly,
  barColor,
  onRename,
}: {
  event: Event;
  readOnly: boolean;
  barColor: string | undefined;
  onRename: (title: string) => void;
}) {
  const [title, setTitle] = useState(event.title);
  if (readOnly) return <SheetItemTitle barColor={barColor}>{event.title}</SheetItemTitle>;
  const save = () => {
    const next = title.trim();
    if (next && next !== event.title) onRename(next);
    else setTitle(event.title);
  };
  return (
    <SheetItemTitle barColor={barColor}>
      <input
        className={styles.titleInput}
        aria-label="Title"
        value={title}
        onChange={(e) => setTitle(e.currentTarget.value)}
        onBlur={save}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape' && title !== event.title) {
            e.stopPropagation();
            setTitle(event.title);
          }
        }}
      />
    </SheetItemTitle>
  );
}

// a short text property edited in place (location, meeting link): saved on Enter or blur
function InlineText({
  label,
  glyph,
  value,
  placeholder,
  valid = () => true,
  onSave,
}: {
  label: string;
  glyph: typeof MapPin;
  value: string;
  placeholder: string;
  valid?: (text: string) => boolean;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  // a save (or another window) changed it: show the new value
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  const save = () => {
    const next = text.trim();
    if (next !== value && valid(next)) onSave(next);
    else setText(value);
  };
  return (
    <label className={styles.inline}>
      <Icon icon={glyph} size={14} className={styles.inlineGlyph} />
      <input
        className={styles.inlineInput}
        aria-label={label}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={save}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape' && text !== value) {
            e.stopPropagation();
            setText(value);
          }
        }}
      />
    </label>
  );
}

function JoinButton({ url }: { url: string }) {
  const openUrl = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <Button size="xs" icon={Video} onClick={() => openUrl.mutate({ url })}>
      Join
    </Button>
  );
}

function MeetingRow({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <DetailRow label="Meeting">
      <span className={styles.meeting}>{url.replace(/^https?:\/\//, '')}</span>
      <JoinButton url={url} />
    </DetailRow>
  );
}

function SyncHint({
  lastSyncedAt,
  url,
  responds,
}: {
  lastSyncedAt: Date;
  url: string;
  responds: boolean;
}) {
  const { formatRelative } = useFormat('minute');
  const openUrl = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <div className={styles.syncHint}>
      <span className={styles.syncLine}>
        Synced from Google Calendar {formatRelative(lastSyncedAt).toLowerCase()}.{' '}
        {responds ? 'Change your response in Google Calendar.' : 'Edit it in Google Calendar.'}
      </span>
      <div>
        <Button size="sm" icon={ExternalLink} onClick={() => openUrl.mutate({ url })}>
          Open in Google Calendar
        </Button>
      </div>
    </div>
  );
}

function CalendarBar({ color }: { color: string | undefined }) {
  return (
    <span className={styles.calendarBar} aria-hidden>
      <span style={{ background: color }} />
    </span>
  );
}

/**
 * The description, in the editor. A one-off saves as you type; a series saves once you leave the
 * editor, so the question of which occurrences is asked once for the edit, not per pause.
 */
function EventDescription({
  event,
  editable,
  series,
  onSave,
}: {
  event: Event;
  editable: boolean;
  series: boolean;
  onSave: (description: string) => Promise<unknown>;
}) {
  const pending = useRef<string | null>(null);
  const createTask = useCreateTask();
  const toDescription = (markdown: string) => (markdown.trim() === '' ? '' : markdown);
  const queryClient = useQueryClient();
  // a one-off's saves; a series' description is saved on leaving the editor (`onBlur`), not as
  // it is typed, and reaches the editor as any change from outside does
  const { initialValue, editor, onChange } = useEditorAutosave(
    event.description ?? '',
    (markdown) => {
      const description = toDescription(markdown);
      writeSaveToCache(queryClient, trpc.events.get.queryKey({ id: event.id }), (cached) => ({
        ...cached,
        description,
      }));
      void onSave(description);
    },
  );
  if (!editable && !event.description) return null;
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    const markdown = pending.current;
    pending.current = null;
    if (markdown !== null && markdown !== (event.description ?? '')) {
      onSave(toDescription(markdown));
    }
  };
  return (
    <div onBlur={series ? onBlur : undefined}>
      <WorkspaceRichTextEditor
        className={styles.description}
        label="Description"
        initialValue={initialValue}
        ref={editor}
        editable={editable}
        placeholder="Add a description…"
        ownerId={event.id}
        openNewTaskDialog={createTask}
        onChange={(markdown) => {
          if (series) pending.current = markdown;
          else onChange(markdown);
        }}
      />
    </div>
  );
}
