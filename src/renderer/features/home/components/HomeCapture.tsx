import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { CalendarId } from '@common/ids';
import { toDateString } from '@common/dates';
import { type ProjectSummary, type SettablePriority, TaskPriority } from '@common/types';
import { CaptureBox, toast, useFormat, type CaptureKind } from '@renderer/components';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { defaultDueDate } from '@renderer/shared/lib/task-defaults';
import { eventMinutes, eventStart, parseCapture } from '../lib/capture';
import {
  CaptureCalendarPicker,
  CaptureDatePicker,
  CaptureLengthPicker,
  CapturePriorityPicker,
  CaptureProjectPicker,
  CaptureStartPicker,
} from './CapturePickers';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { trpc as appTrpc } from '@renderer/ipc';

/** What was picked in the pickers; each wins over what the text says. Cleared after each add. */
interface Picked {
  project?: ProjectSummary | null;
  date?: Date | null;
  priority?: SettablePriority;
  calendarId?: CalendarId;
  /** an event's day and minutes after midnight */
  day?: Date;
  time?: number;
  minutes?: number;
}

const TIPS: Record<CaptureKind, string> = {
  task: 'Type a day, like "tomorrow", and the date fills in. Press Enter to add.',
  note: 'Press Enter to add it and start writing.',
  event: 'Type a day and a time, like "tomorrow at 3pm". Press Enter to add.',
};

/**
 * Home's capture box: Task, Note or Event. The text is read for a date and (events) a time, which
 * fill the pickers and leave the title; Enter creates it with
 * `tasks.create`, `notes.create` (then opens the note) or `events.create`.
 */
export function HomeCapture({ firstRun }: { firstRun: boolean }) {
  const { trpc, ipc } = useWorkspaceApi();
  const { now } = useFormat();
  // the event's start moves with the clock ("Today, 10:30 AM" at the next half hour)
  const minute = useFormat('minute').now;
  const settings = useQuery(appTrpc.settings.get.queryOptions()).data;
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data;
  const openEntity = useOpenEntity();
  const showError = useMutationErrorToast();
  const [kind, setKind] = useState<CaptureKind>('task');
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Picked>({});
  const pick = (next: Picked) => setPicked((current) => ({ ...current, ...next }));

  const parsed = useMemo(
    () =>
      parseCapture(text, {
        today: now,
        now: minute,
        times: kind === 'event',
      }),
    [text, now, minute, kind],
  );

  const projectId = picked.project?.id ?? null;
  const dueDate =
    picked.date !== undefined
      ? picked.date
      : (parsed.date ?? defaultDueDate(settings?.tasks.defaultDueDate, now));
  const priority = picked.priority ?? settings?.tasks.defaultPriority ?? TaskPriority.LOW;
  const localCalendars = (calendars ?? []).filter((c) => c.sourceId === null);
  const length = picked.minutes ?? eventMinutes(settings?.calendar?.defaultEventDuration);
  // the event's start as the box shows it; read again from the clock when it is added
  const startOf = (at: Date) =>
    eventStart({ date: picked.day ?? parsed.date, time: picked.time ?? parsed.time }, at);
  const start = startOf(minute);

  async function create(value: string) {
    const title = parsed.title || value;
    setPicked({});
    try {
      if (kind === 'task') {
        const task = await ipc.tasks.create.mutate({
          title,
          dueDate: dueDate && toDateString(dueDate),
          priority,
          projectId: projectId ?? undefined,
        });
        toast({
          tone: 'success',
          title: 'Task created',
          description: task.title,
          action: { label: 'Open', onClick: () => openEntity({ id: task.id }) },
        });
      } else if (kind === 'note') {
        const note = await ipc.notes.create.mutate({ title, projectId: projectId ?? undefined });
        openEntity({ id: note.id });
      } else {
        const startAt = startOf(new Date());
        const event = await ipc.events.create.mutate({
          title,
          startAt,
          endAt: DateTime.fromJSDate(startAt).plus({ minutes: length }).toJSDate(),
          calendarId: picked.calendarId,
        });
        toast({
          tone: 'success',
          title: 'Event created',
          description: event.title,
          action: { label: 'Open', onClick: () => openEntity(event) },
        });
      }
    } catch (error) {
      // put the text back, so nothing typed is lost
      setText(value);
      showError(error, `Couldn't create the ${kind}`);
    }
  }

  const pickers =
    kind === 'event' ? (
      <>
        <CaptureCalendarPicker
          calendars={localCalendars}
          value={picked.calendarId}
          onChange={(calendarId) => pick({ calendarId })}
        />
        <CaptureStartPicker
          value={start}
          onDateChange={(day) => pick({ day })}
          onTimeChange={(time) => pick({ time })}
        />
        <CaptureLengthPicker value={length} onChange={(minutes) => pick({ minutes })} />
      </>
    ) : (
      <>
        <CaptureProjectPicker
          value={picked.project ?? null}
          onChange={(project) => pick({ project })}
        />
        {kind === 'task' && (
          <>
            <CaptureDatePicker value={dueDate} onChange={(date) => pick({ date })} />
            <CapturePriorityPicker value={priority} onChange={(p) => pick({ priority: p })} />
          </>
        )}
      </>
    );

  return (
    <CaptureBox
      value={text}
      onValueChange={(value) => {
        setText(value);
        if (!value) setPicked({});
      }}
      kind={kind}
      onKindChange={setKind}
      onSubmit={(value) => create(value)}
      pickers={pickers}
      tip={
        firstRun && kind === 'task'
          ? 'Try "Draft Q3 roadmap tomorrow". Press Enter to add it.'
          : TIPS[kind]
      }
    />
  );
}
