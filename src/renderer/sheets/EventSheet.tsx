import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDate,
  Response,
  Time,
  Place,
  Repeat,
  Delete,
  Meeting,
  Favorite,
  OpenIn,
} from '@renderer/components/ui/icons';
import type { EventId } from '@common/ids';
import {
  EventResponse,
  LinkState,
  type Calendar,
  type Event,
  type OriginalStart,
} from '@common/types';
import { toDateString } from '@common/dates';
import { originalStartKey, originalStartOf } from '@common/original-starts';
import { originalStartParam } from '@renderer/shared/lib/sheet';
import {
  Button,
  cn,
  DropdownMenuItem,
  DropdownMenuSeparator,
  EntityPill,
  Icon,
  IconButton,
  PageMenuButton,
  PropertyAddMenu,
  PropertyField,
  PropertyList,
  PropertyValue,
  PROVIDER_LABELS,
  providerOf,
  resolveColor,
  SheetBody,
  SheetDivider,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  Skeleton,
  Stack,
  Text,
  useFormat,
} from '@renderer/components';
import { eventCountdown } from '@renderer/components/event-text';
import { trpc } from '@renderer/ipc';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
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
import { listedEvent } from '@renderer/features/calendar/api/queries';
import { meetingUrlOf } from '@renderer/features/calendar/components/create/CreateEventDialog';
import {
  CalendarPill,
  DayPill,
  endTimeText,
  RepeatPill,
  TimePill,
} from '@renderer/features/calendar/components/pickers';
import { repeatText } from '@renderer/features/calendar/lib/repeat';
import { EventCarriedTasks } from './EventCarriedTasks';
import { EventLinkedTasks } from './EventLinkedTasks';
import { EventNoteSection } from './EventNoteSection';
import { asksInstance, eventTargetOf, occurrenceStartOf } from './event-target';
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
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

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
  const occurrenceStart = occurrenceStartOf(query.data, originalStart, now);

  // where the loaded event draws its actions in the header ("…", Open in Google Calendar)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  return (
    <>
      <SheetHeader actions={<span ref={setActionsSlot} className={styles.actions} />}>
        Event
      </SheetHeader>
      <SheetBody>
        {query.data ? (
          <EventSheetTarget
            key={`${query.data.id}@${occurrenceStart ? originalStartKey(occurrenceStart) : ''}`}
            event={query.data}
            occurrenceStart={occurrenceStart}
            calendars={calendars}
            sheet={sheet}
            actionsSlot={actionsSlot}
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
  actionsSlot,
}: {
  event: Event;
  occurrenceStart: OriginalStart | undefined;
  calendars: readonly Calendar[];
  sheet: SheetNavigation;
  actionsSlot: HTMLElement | null;
}) {
  const asked = asksInstance(event, occurrenceStart);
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
      target={eventTargetOf(event, occurrenceStart, instance.data)}
      cancelled={cancelled}
      notInSeries={notInSeries}
      calendars={calendars}
      sheet={sheet}
      actionsSlot={actionsSlot}
    />
  );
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
  /** the header's slot for the event's actions: its "…" menu (Delete event), Open in Google Calendar */
  actionsSlot: HTMLElement | null;
}

/**
 * The sheet's body for a loaded event. A cancelled one is read-only, and says so in place of
 * adding a note or tasks; what was linked to it before is still listed.
 */
function EventSheetBody({
  target,
  cancelled,
  notInSeries,
  calendars,
  sheet,
  actionsSlot,
}: BodyProps) {
  // another event in the sheet: the row an edit of one occurrence made, a new series
  const showEvent = (id: EventId, start?: OriginalStart) =>
    sheet.show(id, { originalStart: start && originalStartParam(start) });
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
          // a new series opens on its first occurrence (an all-day one's first day)
          showEvent(saved.id, saved.recurrenceRule ? originalStartOf(saved) : undefined);
        } else if (scope === 'all' && target.occurrenceStart && patch.startAt) {
          // the occurrence shown moved with the series: an all-day one to the day it moved to
          const allDay = patch.allDay ?? event.allDay;
          showEvent(
            event.id,
            allDay ? (patch.startDate ?? toDateString(patch.startAt)) : patch.startAt,
          );
        }
      },
    });
  // "11:30 PM – Sat, Dec 5, 7:15 AM": the end's day with it when it is a later one
  const timeRangeText = (start: Date, end: Date) =>
    `${formatTime(start)} – ${endTimeText(start, end, formatTime)}`;
  const timeSummary = (patch: EventPatch) =>
    patch.startAt || patch.endAt
      ? timeRangeText(patch.startAt ?? shown.start, patch.endAt ?? shown.end)
      : undefined;

  // the event's own colour, or else its calendar's (the event is read with it), or else green, as
  // the grid, the agenda and the calendar's pill draw an event with neither
  const barColor =
    resolveColor(event.color) ?? resolveColor(event.calendarColor ?? calendar?.color, 'green');
  const zone = zoneAbbreviation(shown.start);
  const format = useFormat('minute');
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const countdown = eventCountdown(
    { startAt: shown.start, endAt: shown.end, allDay: shown.allDay },
    format,
  );
  // a location or meeting link being added from "+ Add": its field opens, focused, in its row
  const [adding, setAdding] = useState<'location' | 'meeting' | null>(null);
  const addItems = readOnly
    ? []
    : [
        ...(event.location ? [] : [{ key: 'location', label: 'Location', icon: Place }]),
        ...(event.meetingUrl ? [] : [{ key: 'meeting', label: 'Meeting link', icon: Meeting }]),
      ];

  return (
    <>
      <SheetItemHead>
        <SheetTitle
          event={event}
          readOnly={readOnly}
          barColor={barColor}
          onRename={(title) => edit({ title })}
        />
        {/* how soon (amber within the hour), and Join: the sheet's main action, where it starts */}
        {!cancelled && (
          <div className={styles.line} data-testid="event-countdown">
            <span className={cn(styles.countdown, countdown.tone === 'soon' && styles.soon)}>
              {countdown.text}
            </span>
            {event.meetingUrl && <JoinButton url={event.meetingUrl} />}
          </div>
        )}
      </SheetItemHead>
      {readOnly ? (
        <PropertyList>
          <PropertyField label="Date">
            <PropertyValue glyph={CalendarDate}>{dayText(shown.start)}</PropertyValue>
          </PropertyField>
          <PropertyField label="Time">
            <PropertyValue glyph={Time}>
              {shown.allDay ? 'All day' : `${timeRangeText(shown.start, shown.end)} (${zone})`}
            </PropertyValue>
          </PropertyField>
          {rule && (
            <PropertyField label="Repeats">
              <PropertyValue glyph={Repeat}>{repeatText(rule, ruleStart)}</PropertyValue>
            </PropertyField>
          )}
          {calendar && (
            <PropertyField label="Calendar">
              <PropertyValue glyph={<CalendarBar color={resolveColor(calendar.color, 'green')} />}>
                {calendar.name}
              </PropertyValue>
            </PropertyField>
          )}
          {event.location && (
            <PropertyField label="Location">
              <PropertyValue glyph={Place}>{event.location}</PropertyValue>
            </PropertyField>
          )}
          {event.meetingUrl && (
            <PropertyField label="Meeting">
              <PropertyValue glyph={Meeting}>
                {event.meetingUrl.replace(/^https?:\/\//, '')}
              </PropertyValue>
            </PropertyField>
          )}
          {event.response && (
            <PropertyField label="Response">
              <PropertyValue glyph={Response}>{RESPONSE_LABELS[event.response]}</PropertyValue>
            </PropertyField>
          )}
        </PropertyList>
      ) : (
        <div className={styles.properties}>
          <PropertyList>
            <PropertyField label="Date">
              <DayPill
                withGlyph
                value={shown.start}
                onChange={(day) => edit(moveToDay(shown, day), dayText(day))}
              />
            </PropertyField>
            <PropertyField label="Time">
              {shown.allDay ? (
                <EntityPill glyph={Time}>All day</EntityPill>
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
                    after={shown.start}
                    onChange={(time) => {
                      const patch = moveEnd(shown, time);
                      if (patch) edit(patch, timeSummary(patch));
                    }}
                  />
                  <span className={styles.zone}>{zone}</span>
                </>
              )}
            </PropertyField>
            <PropertyField label="Repeats">
              <RepeatPill
                withGlyph
                rule={rule}
                start={ruleStart}
                onChange={(recurrenceRule) => edit({ recurrenceRule })}
              />
            </PropertyField>
            <PropertyField label="Calendar">
              <CalendarPill
                value={event.calendarId}
                calendars={calendars}
                onChange={(calendarId) => edit({ calendarId })}
              />
            </PropertyField>
            {(event.location || adding === 'location') && (
              <PropertyField label="Location">
                <InlineText
                  label="Location"
                  glyph={Place}
                  value={event.location ?? ''}
                  placeholder="Add location"
                  autoFocus={adding === 'location'}
                  onDone={() => setAdding(null)}
                  onSave={(location) => edit({ location })}
                />
              </PropertyField>
            )}
            {(event.meetingUrl || adding === 'meeting') && (
              <PropertyField label="Meeting">
                <InlineText
                  label="Meeting link"
                  glyph={Meeting}
                  value={(event.meetingUrl ?? '').replace(/^https:\/\//, '')}
                  placeholder="Add meeting link"
                  autoFocus={adding === 'meeting'}
                  onDone={() => setAdding(null)}
                  valid={(text) => meetingUrlOf(text) !== null}
                  onSave={(text) => {
                    // an empty field removes the link; `valid` has already refused anything else
                    // that isn't one
                    const url = meetingUrlOf(text);
                    if (url !== null) edit({ meetingUrl: url ?? null });
                  }}
                />
              </PropertyField>
            )}
          </PropertyList>
          {addItems.length > 0 && (
            <div>
              <PropertyAddMenu
                items={addItems}
                onAdd={(key) => setAdding(key as 'location' | 'meeting')}
              />
            </div>
          )}
        </div>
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
      <ItemMentionsSection
        targetId={eventRef.eventId}
        originalStart={eventRef.originalStart}
        page
      />
      {/* in the header: "…" (Add to favorites; Delete event, for one that can be deleted) and,
          for a synced event, Open in Google Calendar */}
      {actionsSlot &&
        createPortal(
          <>
            {synced && event.external && (
              <IconButton
                tone="muted"
                icon={OpenIn}
                label={`Open in ${PROVIDER_LABELS[providerOf(event.external) ?? 'google-calendar']}`}
                onClick={() => openUrl({ url: event.external!.url })}
              />
            )}
            <PageMenuButton>
              <DropdownMenuItem
                icon={Favorite}
                onClick={() => actions.setFavorite(event, event.favoritedAt === null)}
              >
                {event.favoritedAt === null ? 'Add to favorites' : 'Remove from favorites'}
              </DropdownMenuItem>
              {!readOnly && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    icon={Delete}
                    variant="destructive"
                    // gone for good: its entry is replaced, so Back doesn't return to it
                    onClick={() => actions.remove(target, () => sheet.close({ replace: true }))}
                  >
                    Delete event
                  </DropdownMenuItem>
                </>
              )}
            </PageMenuButton>
          </>,
          actionsSlot,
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
  autoFocus = false,
  onDone,
  onSave,
}: {
  label: string;
  glyph: typeof Place;
  value: string;
  placeholder: string;
  valid?: (text: string) => boolean;
  /** just added from "+ Add": the caret goes in at once */
  autoFocus?: boolean;
  /** it was left: a row added from "+ Add" and left empty goes again */
  onDone?: () => void;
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
    onDone?.();
  };
  return (
    <label className={styles.inline}>
      <Icon icon={glyph} size={14} className={styles.inlineGlyph} />
      <input
        className={styles.inlineInput}
        aria-label={label}
        autoFocus={autoFocus}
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
    <Button size="sm" icon={Meeting} onClick={() => openUrl.mutate({ url })}>
      Join
    </Button>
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
      <RichTextEditor
        entityPill={WorkspaceEntityPill}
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
