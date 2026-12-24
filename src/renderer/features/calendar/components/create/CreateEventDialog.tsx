import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  ArrowRight,
  Calendar as CalendarIcon,
  Time,
  Place,
  Repeat,
  Meeting,
} from '@renderer/components/ui/icons';
import type { CalendarId } from '@common/ids';
import { toDateString } from '@common/dates';
import type { AppSettings, Calendar, Event } from '@common/types';
import {
  Button,
  CreateDialogBody,
  CreateDialogContent,
  CreateDialogDescription,
  CreateDialogField,
  CreateDialogFieldList,
  CreateDialogFooter,
  CreateDialogTitleInput,
  Dialog,
  DialogClose,
  Icon,
  Input,
  Switch,
  toast,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { meetingUrlOf } from '../../lib/meeting-url';
import type { ModalProps } from '@renderer/app/modals';
import type { RichTextEditorHandle } from '@renderer/editor/RichTextEditor';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { CalendarPill, DayPill, RepeatPill, TimePill } from '../pickers';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

/** Where the dialog opens: a slot selected on the grid, or New Event's next hour. */
export interface EventDraftRange {
  start: Date;
  /** exclusive; for an all-day draft the midnight after its last day */
  end: Date;
  allDay: boolean;
}

/**
 * How long time is scheduled for a task when no length was chosen (a click on the grid, a new
 * task's Schedule time): an hour, whatever the default event length (15 minutes suits a meeting,
 * not time to work). A drag schedules its own range.
 */
export const SCHEDULED_MINUTES = 60;

const DURATION_MINUTES: Record<AppSettings['calendar']['defaultEventDuration'], number> = {
  '15m': 15,
  '30m': 30,
  '1h': 60,
};

/** The setting's default event length, in minutes. */
export function defaultDurationMinutes(
  settings: Pick<AppSettings, 'calendar'> | undefined,
): number {
  return DURATION_MINUTES[settings?.calendar.defaultEventDuration ?? '1h'];
}

/**
 * The range a selection on the grid gives the dialog: a drag keeps its range; a click (one 15
 * minute slot) lasts the default event length; an all-day or month click is that day.
 */
export function draftFromSelection(
  selection: EventDraftRange,
  durationMinutes: number,
): EventDraftRange {
  const length = selection.end.getTime() - selection.start.getTime();
  if (!selection.allDay && length <= 15 * 60_000) {
    return {
      start: selection.start,
      end: new Date(selection.start.getTime() + durationMinutes * 60_000),
      allDay: false,
    };
  }
  return selection;
}

/**
 * New Event's draft on `day`: from the next hour when it's today, else 9:00, lasting the default
 * event length.
 */
export function draftForDay(day: Date, now: Date, durationMinutes: number): EventDraftRange {
  const date = DateTime.fromJSDate(day).startOf('day');
  const today = DateTime.fromJSDate(now);
  const start = date.hasSame(today, 'day')
    ? today.startOf('hour').plus({ hours: 1 })
    : date.set({ hour: 9 });
  return {
    start: start.toJSDate(),
    end: start.plus({ minutes: durationMinutes }).toJSDate(),
    allDay: false,
  };
}

/**
 * The times an all-day draft takes when All day is switched off. A draft of whole days (a month
 * or all-day click: midnight to a later midnight) has no times of its own, so it takes New
 * Event's for its first day; left as it was it ran "12:00 AM → 12:00 AM", a 24 hour event. One
 * with times (All day switched on over them, then off) keeps them.
 */
export function timedFromAllDay(
  draft: Pick<EventDraftRange, 'start' | 'end'>,
  now: Date,
  durationMinutes: number,
): Pick<EventDraftRange, 'start' | 'end'> {
  const start = DateTime.fromJSDate(draft.start);
  const end = DateTime.fromJSDate(draft.end);
  const wholeDays = +start === +start.startOf('day') && +end === +end.startOf('day') && end > start;
  if (!wholeDays) return draft;
  const { start: from, end: to } = draftForDay(draft.start, now, durationMinutes);
  return { start: from, end: to };
}

/** The calendar a new event goes on: the first local one, the default calendar when it's first. */
export function defaultCalendar(calendars: readonly Calendar[]): Calendar | undefined {
  const local = calendars.filter((calendar) => calendar.sourceId === null);
  return local.find((calendar) => calendar.visible) ?? local[0];
}

export interface CreateEventDialogProps extends ModalProps {
  range: EventDraftRange;
  /** the event was created: "Open" in its toast */
  onOpenEvent?: (event: Event) => void;
}

/**
 * New event (Figma `7175:42495`): the title, then a field per property: when (the day, start →
 * end, All day), repeat, calendar, location, meeting link and description. Opened from New Event
 * and from a slot selected on the grid. ⌘↵ or Enter in the title creates it.
 *
 */
export function CreateEventDialog({ range, onOpenEvent, ...modal }: CreateEventDialogProps) {
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  const settings = useSettings();
  const showError = useMutationErrorToast('Couldn’t create the event');
  const titleRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState('');
  const [start, setStart] = useState(range.start);
  const [end, setEnd] = useState(range.end);
  const [allDay, setAllDay] = useState(range.allDay);
  const [rule, setRule] = useState<string | null>(null);
  const [calendarId, setCalendarId] = useState<CalendarId | undefined>(undefined);
  const [location, setLocation] = useState('');
  const [meeting, setMeeting] = useState('');
  // the description's editor, read when the item is made
  const descriptionRef = useRef<RichTextEditorHandle>(null);
  const [saving, setSaving] = useState(false);

  // the one picked from the options, or the default
  const calendar =
    calendars.find((option) => option.id === calendarId) ?? defaultCalendar(calendars);
  const meetingUrl = meetingUrlOf(meeting);
  const validTimes = allDay || end.getTime() > start.getTime();
  const canCreate = title.trim().length > 0 && !saving && meetingUrl !== null && validTimes;

  // the day moves both ends; a new start keeps the length
  const moveDay = (day: Date) => {
    const shift = DateTime.fromJSDate(day)
      .startOf('day')
      .diff(DateTime.fromJSDate(start).startOf('day'), 'days').days;
    setStart(
      DateTime.fromJSDate(start)
        .plus({ days: Math.round(shift) })
        .toJSDate(),
    );
    setEnd(
      DateTime.fromJSDate(end)
        .plus({ days: Math.round(shift) })
        .toJSDate(),
    );
  };
  const moveStart = (time: Date) => {
    setEnd(new Date(time.getTime() + (end.getTime() - start.getTime())));
    setStart(time);
  };

  async function create() {
    if (!canCreate) return;
    setSaving(true);
    const day = DateTime.fromJSDate(start).startOf('day');
    // an all-day event lasts to the midnight after its last day, a day at least
    const lastDay = DateTime.fromJSDate(end).startOf('day');
    const endDay = lastDay > day ? lastDay : day.plus({ days: 1 });
    const timing = allDay
      ? {
          startAt: day.toJSDate(),
          endAt: endDay.toJSDate(),
          allDay: true,
          startDate: toDateString(day.toJSDate()),
          endDate: toDateString(endDay.toJSDate()),
        }
      : { startAt: start, endAt: end, allDay: false };
    const description = descriptionRef.current?.markdown().trim();
    try {
      const event = await ipc.events.create.mutate({
        title: title.trim(),
        ...timing,
        ...(rule && { recurrenceRule: rule }),
        ...(calendar && { calendarId: calendar.id }),
        ...(location.trim() && { location: location.trim() }),
        ...(meetingUrl && { meetingUrl }),
        ...(description && { description }),
      });
      toast({
        tone: 'success',
        title: 'Event created',
        description: event.title,
        action: onOpenEvent && { label: 'Open', onClick: () => onOpenEvent(event) },
      });
      modal.onOpenChange(false);
    } catch (error) {
      showError(error);
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create();
  }

  // ⌘↵ anywhere in the dialog creates, but where the description took it (a table's next row)
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.defaultPrevented) {
      event.preventDefault();
      create();
    }
  }

  return (
    <Dialog {...modal}>
      <CreateDialogContent
        size="event"
        aria-label="New event"
        initialFocus={titleRef}
        onKeyDown={onKeyDown}
        data-testid="create-event"
      >
        <KeyScope name="dialog">
          <form onSubmit={onSubmit}>
            <CreateDialogBody>
              <CreateDialogTitleInput
                ref={titleRef}
                placeholder="Event title"
                aria-label="Title"
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
              />
              <CreateDialogFieldList>
                <CreateDialogField icon={Time} label="When">
                  <DayPill value={start} onChange={moveDay} />
                  {!allDay && (
                    <>
                      <TimePill label="Start time" value={start} onChange={moveStart} />
                      <Icon
                        icon={ArrowRight}
                        size={12}
                        style={{ color: 'var(--muted-foreground)' }}
                      />
                      <TimePill label="End time" value={end} after={start} onChange={setEnd} />
                    </>
                  )}
                  <span style={{ marginLeft: 'auto' }}>
                    <Switch
                      checked={allDay}
                      onCheckedChange={(checked: boolean) => {
                        setAllDay(checked);
                        if (checked) return;
                        const timed = timedFromAllDay(
                          { start, end },
                          new Date(),
                          defaultDurationMinutes(settings),
                        );
                        setStart(timed.start);
                        setEnd(timed.end);
                      }}
                    >
                      All day
                    </Switch>
                  </span>
                </CreateDialogField>
                <CreateDialogField icon={Repeat} label="Repeat">
                  <RepeatPill rule={rule} start={start} onChange={setRule} />
                </CreateDialogField>
                {calendar && (
                  <CreateDialogField icon={CalendarIcon} label="Calendar">
                    <CalendarPill value={calendar} calendars={calendars} onChange={setCalendarId} />
                  </CreateDialogField>
                )}
                <CreateDialogField icon={Place} label="Location">
                  <Input
                    placeholder="Add location"
                    aria-label="Location"
                    value={location}
                    onChange={(event) => setLocation(event.currentTarget.value)}
                  />
                </CreateDialogField>
                <CreateDialogField icon={Meeting} label="Meeting link">
                  <Input
                    placeholder="Add meeting link"
                    aria-label="Meeting link"
                    aria-invalid={meetingUrl === null || undefined}
                    value={meeting}
                    onChange={(event) => setMeeting(event.currentTarget.value)}
                  />
                </CreateDialogField>
              </CreateDialogFieldList>
              {/* the event's text, under a line: what it is about, not one more property */}
              <CreateDialogDescription
                entityPill={WorkspaceEntityPill}
                // a table's controls fit the dialog's narrow margins
                compact
                ref={descriptionRef}
              />
            </CreateDialogBody>
            <CreateDialogFooter>
              <DialogClose render={<Button type="button" />}>Cancel</DialogClose>
              <Button type="submit" variant="primary" keys="⌘↵" disabled={!canCreate}>
                Create event
              </Button>
            </CreateDialogFooter>
          </form>
        </KeyScope>
      </CreateDialogContent>
    </Dialog>
  );
}
