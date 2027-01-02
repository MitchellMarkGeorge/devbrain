import { SheetGone } from './SheetGone';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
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
  Input,
  IconButton,
  PageMenuButton,
  PropertyRow,
  PropertyValue,
  PROVIDER_LABELS,
  providerOf,
  resolveColor,
  SheetBody,
  SheetFooter,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  SheetItemTitleInput,
  SourcePill,
  PillHoverCard,
  Text,
  useFormat,
} from '@renderer/components';
import { SheetBodySkeleton } from './SheetBodySkeleton';
import { eventCountdown } from '@renderer/components/event-text';
import { RichTextEditor, type RichTextEditorHandle } from '@renderer/editor/RichTextEditor';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { dayText, useEventActions } from '@renderer/features/calendar/hooks/use-event-actions';
import {
  eventRefOf,
  seriesOccurrenceOf,
  type EventTarget,
} from '@renderer/features/calendar/lib/occurrence';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { listedEvent } from '@renderer/features/calendar/api/queries';
import {
  changedLabels,
  draftPatch,
  isMeetingLink,
  listText,
  type EventFields,
} from '@renderer/features/calendar/lib/event-draft';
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
import type { SheetEventDraft, SheetNavigation } from './types';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import {
  moveEnd,
  moveStart,
  moveToDay,
  shownTiming,
  zoneAbbreviation,
} from '@renderer/features/calendar/lib/timing';
import styles from './EventSheet.module.css';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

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
  /** its unsaved changes, which the page's `useSheet` holds */
  eventDraft: SheetEventDraft;
}

/**
 * An event in the sheet beside the calendar (`?sheet=evt_…`, Figma `7175:30140`): the event's
 * detail view, as events have no page of their own, drawn in the page's `EntitySheet`. A local
 * event is edited in place and saved explicitly: its changes are a draft until Save, in the bar the
 * first one brings up, which for a series asks once which occurrences they apply to. A
 * synced (Google) event is read-only, with your response. Its note and its linked tasks open in
 * the same sheet, each a history entry of its own.
 *
 * A series is always shown at one occurrence, with that occurrence's note and tasks
 * (docs/calendar/occurrence-links.md): the URL's `originalStart`, or when it names none (a search result,
 * Recents, a mention of the series) its next occurrence, or its last once it has ended.
 */
export function EventSheet({ eventId, originalStart, sheet, eventDraft }: EventSheetProps) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const queryClient = useQueryClient();
  // drawn at once from the grid's own row while the event itself loads, so moving from one event
  // to another never flashes the skeleton
  const query = useQuery({
    ...trpc.events.get.queryOptions({ id: eventId }),
    placeholderData: () => listedEvent(api, queryClient, eventId),
  });
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  const { now } = useFormat('minute');
  const occurrenceStart = occurrenceStartOf(query.data, originalStart, now);
  // Deleted, which a read after the first says too: the event's card on the grid deletes it with
  // this sheet open, and the query keeps the event it last read beside the error
  const gone = query.isError && ipcErrorCode(query.error) === 'not_found';

  // where the loaded event draws its actions in the header ("…", Open in Google Calendar)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  // the form its fields are in, which the unsaved changes' bar submits: the bar is the sheet's, not
  // the event's body's, so it can close as a save moves the sheet to another item
  const formId = useId();
  const [saving, setSaving] = useState(false);

  return (
    <>
      <SheetHeader actions={<span ref={setActionsSlot} className={styles.actions} />}>
        Event
      </SheetHeader>
      <SheetBody>
        {gone ? (
          <SheetGone noun="event" onClose={() => sheet.close()} />
        ) : query.data ? (
          <EventSheetTarget
            key={`${query.data.id}@${occurrenceStart ? originalStartKey(occurrenceStart) : ''}`}
            event={query.data}
            loaded={!query.isPlaceholderData}
            occurrenceStart={occurrenceStart}
            calendars={calendars}
            sheet={sheet}
            eventDraft={eventDraft}
            actionsSlot={actionsSlot}
            formId={formId}
            saving={saving}
            onSaving={setSaving}
          />
        ) : query.isError ? (
          // as a page's failed read: why, and Retry, which reads the event again
          <LoadError
            placement="inline"
            title="This event couldn't be loaded"
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : (
          <SheetBodySkeleton />
        )}
      </SheetBody>
      <DraftBar eventDraft={eventDraft} formId={formId} saving={saving} />
    </>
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
  loaded,
  occurrenceStart,
  calendars,
  sheet,
  eventDraft,
  actionsSlot,
  formId,
  saving,
  onSaving,
}: {
  event: Event;
  /** the event itself is read, not only the grid's row it is first drawn from */
  loaded: boolean;
  occurrenceStart: OriginalStart | undefined;
  calendars: readonly Calendar[];
  sheet: SheetNavigation;
  eventDraft: SheetEventDraft;
  actionsSlot: HTMLElement | null;
  formId: string;
  saving: boolean;
  onSaving: (saving: boolean) => void;
}) {
  const api = useWorkspaceApi();
  const asked = asksInstance(event, occurrenceStart);
  const instance = useQuery({
    ...eventInstanceQuery(api, { eventId: event.id, originalStart: occurrenceStart }),
    enabled: asked,
  });
  // Recents holds the event shown: a series, or an occurrence's own row where it has one
  useRecordView(instance.data?.event.id ?? event.id, loaded && (!asked || instance.isSuccess));
  if (asked && !instance.data) {
    return instance.isError ? (
      <Text tone="muted">This event couldn't be loaded.</Text>
    ) : (
      <SheetBodySkeleton />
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
      eventDraft={eventDraft}
      actionsSlot={actionsSlot}
      formId={formId}
      saving={saving}
      onSaving={onSaving}
    />
  );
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
  eventDraft: SheetEventDraft;
  /** the id of the form the fields are in, which the unsaved changes' bar submits */
  formId: string;
  /** a save is asking about a series, or being written */
  saving: boolean;
  onSaving: (saving: boolean) => void;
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
  eventDraft,
  actionsSlot,
  formId,
  saving,
  onSaving,
}: BodyProps) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  // another event in the sheet: the row an edit of one occurrence made, a new series
  const showEvent = (id: EventId, start?: OriginalStart) =>
    sheet.show(id, { originalStart: start && originalStartParam(start) });
  const { event } = target;
  const { calendar } = event;
  const synced = event.external != null;
  const readOnly = synced || cancelled;
  const occurrence = seriesOccurrenceOf(target);
  const eventRef = eventRefOf(target);
  // an override repeats with its series: its rule is the series'
  const series = useQuery({
    ...trpc.events.get.queryOptions({ id: occurrence?.seriesId ?? event.id }),
    enabled: occurrence !== null && occurrence.seriesId !== event.id,
  }).data;
  // the series: the event itself, or an override's series once loaded
  const seriesEvent = event.recurrenceRule ? event : event.seriesId ? series : undefined;
  const rule = event.seriesId ? (series?.recurrenceRule ?? null) : event.recurrenceRule;
  const ruleStart = event.seriesId ? (series?.startAt ?? event.startAt) : event.startAt;
  const shown = shownTiming(event, occurrence);
  const { formatTime } = useFormat();
  const actions = useEventActions();
  // where a synced event comes from: its pill leads the links
  const provider = event.external ? providerOf(event.external) : undefined;

  // the event as it is saved, and over it the changes not saved yet: what the fields show
  const saved: EventFields = {
    title: event.title,
    timing: shown,
    recurrenceRule: rule,
    calendarId: event.calendarId,
    location: event.location ?? '',
    meetingUrl: (event.meetingUrl ?? '').replace(/^https:\/\//, ''),
    description: event.description ?? '',
  };
  const draft = readOnly ? undefined : eventDraft.draft?.fields;
  const fields: EventFields = { ...saved, ...draft };
  const { timing } = fields;
  const change = (next: Partial<EventFields>) => eventDraft.change(next, saved);
  const changed = draft ? changedLabels({ fields: draft, saved }) : [];
  const patch = draft ? draftPatch({ fields: draft, saved }) : null;
  const save = () => {
    if (!patch || saving) return;
    onSaving(true);
    void actions.edit(target, patch, {
      changed: listText(changed),
      // the question was cancelled, or the write failed: the changes are still there to save
      onNotSaved: () => onSaving(false),
      onSaved: (now, scope) => {
        onSaving(false);
        const at = (id: EventId, start?: OriginalStart) => ({
          id,
          originalStart: start && originalStartParam(start),
        });
        if (now.id !== event.id && now.id !== event.seriesId) {
          // a new series opens on its first occurrence (an all-day one's first day)
          eventDraft.settle(at(now.id, now.recurrenceRule ? originalStartOf(now) : undefined));
        } else if (now.id === event.id && scope !== 'this' && target.occurrenceStart) {
          // The series itself changed ("All events", or "This and following" from its first
          // meeting, which core writes on the series), so it may no longer meet at the time the
          // sheet names, and the sheet would say the meeting is unscheduled.
          if (draft?.timing) {
            // the occurrence shown moved with the series: an all-day one to the day it moved to
            const { start, allDay } = draft.timing;
            eventDraft.settle(at(event.id, allDay ? toDateString(start) : start));
          } else if (draft?.recurrenceRule !== undefined) {
            // it repeats another way: its next meeting, as a series opened with none named
            eventDraft.settle(at(event.id));
          } else {
            eventDraft.settle();
          }
        } else {
          // the event's own row, which stays what the sheet shows (a meeting edited on its own,
          // whose series "All events" changed)
          eventDraft.settle();
        }
      },
    });
  };
  // "11:30 PM – Sat, Dec 5, 7:15 AM": the end's day with it when it is a later one
  const timeRangeText = (start: Date, end: Date) =>
    `${formatTime(start)} – ${endTimeText(start, end, formatTime)}`;

  // the event's own colour, or else its calendar's (the event is read with it), or else green, as
  // the grid, the agenda and the calendar's pill draw an event with neither
  const shownCalendar = calendars.find((option) => option.id === fields.calendarId) ?? calendar;
  const barColor = resolveColor(event.color) ?? resolveColor(shownCalendar.color, 'green');
  const zone = zoneAbbreviation(shown.start);
  const format = useFormat('minute');
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const countdown = eventCountdown(
    { startAt: shown.start, endAt: shown.end, allDay: shown.allDay },
    format,
  );
  // whether anything mentions it (its pill reads the same list): if so, the links group is drawn
  const mentioned =
    (useQuery(mentionsQuery(api, eventRef.eventId, eventRef.originalStart)).data?.length ?? 0) > 0;
  // a location or meeting link being added from "+ Add": its field opens, focused, among the pills
  const [adding, setAdding] = useState<'location' | 'meeting' | null>(null);
  // an emptied location is saved as "", not null: it is none all the same, or its empty field
  // stayed for good and "Add" no longer offered it
  const hasLocation = (event.location ?? '') !== '' || fields.location !== '';
  const hasMeeting = event.meetingUrl !== null || fields.meetingUrl !== '';
  const addItems = readOnly
    ? []
    : [
        ...(hasLocation ? [] : [{ key: 'location', label: 'Location', icon: Place }]),
        ...(hasMeeting ? [] : [{ key: 'meeting', label: 'Meeting link', icon: Meeting }]),
      ];

  return (
    <>
      {/* ⌘↵ saves from any of its fields, but where the description took it (a table's next row) */}
      <form
        id={formId}
        className={styles.fields}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.defaultPrevented) return;
          e.preventDefault();
          save();
        }}
      >
        <SheetItemHead>
          <SheetTitle
            value={fields.title}
            saved={event.title}
            readOnly={readOnly}
            barColor={barColor}
            onChange={(title) => change({ title })}
            onSubmit={save}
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
        {/* its properties as the task sheet's: a row of pills that wraps, ending in "+ Add", then
          what mentions it. A synced or cancelled event's are words, as nothing here changes them */}
        <PropertyRow
          properties={
            readOnly ? (
              <>
                <PropertyValue glyph={CalendarDate} title="Date">
                  {dayText(shown.start)}
                </PropertyValue>
                <PropertyValue glyph={Time} title="Time">
                  {shown.allDay ? 'All day' : `${timeRangeText(shown.start, shown.end)} (${zone})`}
                </PropertyValue>
                {rule && (
                  <PropertyValue glyph={Repeat} title="Repeats">
                    {repeatText(rule, ruleStart)}
                  </PropertyValue>
                )}
                <PropertyValue
                  glyph={<CalendarBar color={resolveColor(calendar.color, 'green')} />}
                  title="Calendar"
                >
                  {calendar.name}
                </PropertyValue>
                {event.location && (
                  <PropertyValue glyph={Place} title="Location">
                    {event.location}
                  </PropertyValue>
                )}
                {event.meetingUrl && (
                  <PropertyValue glyph={Meeting} title="Meeting link">
                    {event.meetingUrl.replace(/^https?:\/\//, '')}
                  </PropertyValue>
                )}
                {event.response && (
                  <PropertyValue glyph={Response} title="Response">
                    {RESPONSE_LABELS[event.response]}
                  </PropertyValue>
                )}
              </>
            ) : (
              <>
                <DayPill
                  withGlyph
                  value={timing.start}
                  onChange={(day) => change({ timing: moveToDay(timing, day) })}
                />
                {shown.allDay ? (
                  <EntityPill glyph={Time}>All day</EntityPill>
                ) : (
                  // one value: its two ends stay together when the row wraps
                  <span className={styles.time}>
                    <TimePill
                      label="Start time"
                      value={timing.start}
                      onChange={(time) => change({ timing: moveStart(timing, time) })}
                    />
                    <Icon icon={ArrowRight} size={12} className={styles.arrow} />
                    <TimePill
                      label="End time"
                      value={timing.end}
                      after={timing.start}
                      onChange={(time) => {
                        const next = moveEnd(timing, time);
                        if (next) change({ timing: next });
                      }}
                    />
                    <span className={styles.zone}>{zone}</span>
                  </span>
                )}
                <RepeatPill
                  withGlyph
                  rule={fields.recurrenceRule}
                  start={ruleStart}
                  onChange={(recurrenceRule) => change({ recurrenceRule })}
                />
                <CalendarPill
                  value={shownCalendar}
                  calendars={calendars}
                  onChange={(calendarId) => change({ calendarId })}
                />
                {(hasLocation || adding === 'location') && (
                  <InlineText
                    label="Location"
                    glyph={Place}
                    value={fields.location}
                    saved={saved.location}
                    placeholder="Add location"
                    autoFocus={adding === 'location'}
                    onDone={() => setAdding(null)}
                    onChange={(location) => change({ location })}
                    onSubmit={save}
                  />
                )}
                {(hasMeeting || adding === 'meeting') && (
                  <InlineText
                    label="Meeting link"
                    glyph={Meeting}
                    value={fields.meetingUrl}
                    saved={saved.meetingUrl}
                    placeholder="Add meeting link"
                    autoFocus={adding === 'meeting'}
                    onDone={() => setAdding(null)}
                    valid={isMeetingLink(fields.meetingUrl)}
                    onChange={(meetingUrl) => change({ meetingUrl })}
                    onSubmit={save}
                  />
                )}
              </>
            )
          }
          // where a synced one comes from, then, an occurrence's: what mentions it and what
          // mentions its series
          links={
            provider || mentioned ? (
              <>
                {provider && event.external && (
                  // its card says when it was synced, with Open in… and Copy URL
                  <PillHoverCard
                    target={{ type: 'source', title: event.title, external: event.external }}
                  >
                    <SourcePill
                      provider={provider}
                      onClick={() => openUrl({ url: event.external!.url })}
                    >
                      {PROVIDER_LABELS[provider]}
                    </SourcePill>
                  </PillHoverCard>
                )}
                {mentioned && (
                  <ItemMentionsPill
                    targetId={eventRef.eventId}
                    originalStart={eventRef.originalStart}
                  />
                )}
              </>
            ) : undefined
          }
          addItems={addItems}
          onAdd={(key) => setAdding(key as 'location' | 'meeting')}
        />
        <EventDescription
          event={event}
          draft={draft?.description}
          editable={!readOnly}
          onChange={(description) => change({ description })}
        />
      </form>
      {cancelled && (
        <Text size="sm" tone="subtle" data-testid="event-cancelled">
          {notInSeries
            ? "This occurrence is unscheduled: the event's time or repeat changed."
            : occurrence
              ? 'This occurrence was canceled.'
              : 'This event was canceled.'}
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
      {/* in the header: "…" (Favorite; Delete event, for one that can be deleted) and,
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
                {event.favoritedAt === null ? 'Favorite' : 'Unfavorite'}
              </DropdownMenuItem>
              {!readOnly && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    icon={Delete}
                    variant="destructive"
                    // gone for good: its entry is replaced, so Back doesn't return to it
                    onClick={() =>
                      actions.remove(target, () => {
                        eventDraft.discard();
                        sheet.close({ replace: true });
                      })
                    }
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

/**
 * The unsaved changes' bar, at the sheet's foot: Discard, and Save, which submits the form the
 * event's fields are in. When it goes with the focus in it (Save or Discard pressed), focus goes to
 * the sheet, not the window's body.
 */
function DraftBar({
  eventDraft,
  formId,
  saving,
}: {
  eventDraft: SheetEventDraft;
  formId: string;
  saving: boolean;
}) {
  const { draft } = eventDraft;
  const open = draft !== null && !draft.settled && changedLabels(draft).length > 0;
  // false for changes that can't be saved: no title, a meeting link that isn't one
  const canSave = open && !saving && draftPatch(draft) !== null;
  useEffect(() => {
    if (!open) return;
    return () => {
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== document.body && !active.closest('[inert]')) return;
        document.querySelector<HTMLElement>('[data-sheet]')?.focus({ preventScroll: true });
      });
    };
  }, [open]);
  return (
    <SheetFooter open={open} status="Event changed" data-testid="event-draft">
      <Button size="sm" onClick={eventDraft.discard}>
        Discard
      </Button>
      <Button type="submit" form={formId} size="sm" variant="primary" keys="⌘↵" disabled={!canSave}>
        Save
      </Button>
    </SheetFooter>
  );
}

// a one-line field's keys: Enter (and ⌘↵) saves the sheet's changes, and Esc puts this field back to what is
// saved before it closes the sheet
function fieldKeys(changed: boolean, revert: () => void, submit: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      // handled here, so the fields' own ⌘↵ doesn't save a second time
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape' && changed) {
      e.stopPropagation();
      revert();
    }
  };
}

// the title, editable in place for a local event
function SheetTitle({
  value,
  saved,
  readOnly,
  barColor,
  onChange,
  onSubmit,
}: {
  value: string;
  saved: string;
  readOnly: boolean;
  barColor: string | undefined;
  onChange: (title: string) => void;
  onSubmit: () => void;
}) {
  if (readOnly) return <SheetItemTitle barColor={barColor}>{value}</SheetItemTitle>;
  return (
    <SheetItemTitle barColor={barColor}>
      <SheetItemTitleInput
        aria-label="Title"
        aria-invalid={value.trim() === '' || undefined}
        placeholder="Event title"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        onKeyDown={fieldKeys(value !== saved, () => onChange(saved), onSubmit)}
      />
    </SheetItemTitle>
  );
}

// a short text property edited in place (location, meeting link)
function InlineText({
  label,
  glyph,
  value,
  saved,
  placeholder,
  valid = true,
  autoFocus = false,
  onDone,
  onChange,
  onSubmit,
}: {
  label: string;
  glyph: typeof Place;
  value: string;
  saved: string;
  placeholder: string;
  /** false for text that can't be saved: marked, and Save waits */
  valid?: boolean;
  /** just added from "+ Add": the caret goes in at once */
  autoFocus?: boolean;
  /** it was left: a row added from "+ Add" and left empty goes again */
  onDone: () => void;
  onChange: (text: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Input
      variant="inline"
      icon={glyph}
      aria-label={label}
      aria-invalid={!valid || undefined}
      autoFocus={autoFocus}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.currentTarget.value)}
      onBlur={onDone}
      onKeyDown={fieldKeys(value !== saved, () => onChange(saved), onSubmit)}
    />
  );
}

function JoinButton({ url }: { url: string }) {
  const { trpc } = useWorkspaceApi();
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
 * The description, in the editor, which holds its own text. It is given the saved one whenever
 * nothing in the draft changes it: after a discard, or a change from outside.
 */
function EventDescription({
  event,
  draft,
  editable,
  onChange,
}: {
  event: Event;
  /** the text not saved yet */
  draft: string | undefined;
  editable: boolean;
  onChange: (description: string) => void;
}) {
  const createTask = useCreateTask();
  const editor = useRef<RichTextEditorHandle>(null);
  const saved = event.description ?? '';
  const [initialValue] = useState(draft ?? saved);
  const edited = draft !== undefined;
  useEffect(() => {
    const handle = editor.current;
    if (!edited && handle && handle.markdown().trim() !== saved.trim()) handle.load(saved);
  }, [saved, edited]);
  if (!editable && !event.description) return null;
  return (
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
      onChange={onChange}
    />
  );
}
