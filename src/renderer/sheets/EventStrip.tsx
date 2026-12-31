import { useMutation, useQuery } from '@tanstack/react-query';
import { Meeting } from '@renderer/components/ui/icons';
import { Button, cn, ColourBar, resolveColor, SheetCard, useFormat } from '@renderer/components';
import { eventCountdown } from '@renderer/components/event-text';
import { eventInstanceQuery, type EventLinkRef } from '@renderer/shared/api/events';
import styles from './EventStrip.module.css';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

export interface EventStripProps {
  /** the note's event link: its event and, for an occurrence of a series, the occurrence's start */
  eventRef: EventLinkRef;
}

/**
 * The occurrence a note is for, as a soft card under the note's name in its sheet: the event's colour
 * and title, how soon it is, its times and place, and Join: "Mitchell / Jesse 1:1",
 * "In 12m", then "10:30 – 11:00 AM" and "Room 2A" a step quieter. It names the instance the note's own link names
 * (`events.getInstance`): one occurrence of a series (its row's title and times when it was edited),
 * however the note was opened, from the calendar or anywhere else. An occurrence or event no longer on
 * the calendar says "Cancelled" in place of how soon. Nothing is drawn until it has loaded, or
 * when the event is gone.
 */
export function EventStrip({ eventRef }: EventStripProps) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const format = useFormat('minute');
  const openUrl = useMutation(trpc.workspace.openUrl.mutationOptions());
  const instance = useQuery(eventInstanceQuery(api, eventRef)).data;
  if (!instance) return null;

  const { event, start, end, cancelled, notInSeries } = instance;
  // the event's own colour, or else its calendar's
  const color = resolveColor(event.color) ?? resolveColor(event.calendar.color, 'green');
  const countdown = eventCountdown({ startAt: start, endAt: end, allDay: event.allDay }, format);
  const times = event.allDay
    ? 'All day'
    : `${format.formatTime(start)} – ${format.formatTime(end)}`;
  return (
    <SheetCard data-testid="event-strip">
      <ColourBar color={color} height={32} />
      <div className={styles.text}>
        <span className={styles.title}>{event.title}</span>
        <span className={styles.meta}>
          {cancelled ? (
            <span className={styles.lead}>{notInSeries ? 'Unscheduled' : 'Canceled'}</span>
          ) : (
            <span className={cn(styles.lead, countdown.tone === 'soon' && styles.soon)}>
              {countdown.text}
            </span>
          )}
          <span>{cancelled ? format.formatDate(start) : times}</span>
          {event.location && <span className={styles.location}>{event.location}</span>}
        </span>
      </div>
      {event.meetingUrl && !cancelled && (
        <Button size="sm" icon={Meeting} onClick={() => openUrl.mutate({ url: event.meetingUrl! })}>
          Join
        </Button>
      )}
    </SheetCard>
  );
}
