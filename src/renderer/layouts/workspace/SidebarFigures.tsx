import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useParams, useRouterState } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import { AnimatePresence } from 'motion/react';
import {
  resolveColor,
  SidebarItem,
  SidebarUpNext,
  useFormat,
  type SidebarItemProps,
} from '@renderer/components';
import { relativeTime } from '@renderer/components/lib/format';
import { meetingsQuery, startOfToday } from '@renderer/features/home/api/queries';
import { meetingsOf, type Meeting } from '@renderer/features/home/lib/summary';
import { focusCountQuery } from '@renderer/features/tasks/api/queries';
import { focusSearchSchema, resolveTasksSearch } from '@renderer/features/tasks/api/search';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// The figures at the end of the sidebar's pages (docs/design-system/proposals/quiet/sidebar.md):
// each page that carries one is an item of its own, which reads its figure itself, so a figure that
// changes re-renders that item and no other part of the sidebar.

/** A page's item, as the sidebar draws it, without the figure the item reads itself. */
export type PageItemProps = Omit<SidebarItemProps, 'meta' | 'metaTone' | 'metaLabel'>;

/** a page's search as it was last shown (the root layout keeps them), by its path */
type SearchOf = (pathname: string) => Record<string, unknown> | undefined;

/**
 * Focus, with how many tasks are in focus at its end: the open tasks the Focus page holds (In
 * progress, To do and Overdue) in the page's period, as it is set now or was when the page was last
 * left, whatever its filters. None while there are none, or before it has loaded.
 */
export function FocusItem({ searchOf, ...props }: PageItemProps & { searchOf: SearchOf }) {
  const count = useFocusCount(searchOf);
  return (
    <SidebarItem
      {...props}
      meta={count}
      metaLabel={count === 1 ? '1 task in focus' : `${count} tasks in focus`}
    />
  );
}

function useFocusCount(searchOf: SearchOf): number | undefined {
  const api = useWorkspaceApi();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  // the day it counts on: it moves at midnight, and the period with it
  const { now } = useFormat('day');
  const settings = useSettings();
  const path = `/app/${workspaceId}/focus`;
  // the page's own search while it is shown, so the figure follows its period as it is set; on
  // another page, the one it was left with. Before it has been shown, the Focus period setting
  const search = useRouterState({
    select: (state) => {
      const shown = state.resolvedLocation ?? state.location;
      return shown.pathname === path ? shown.search : undefined;
    },
  });
  const parsed = focusSearchSchema.safeParse(search ?? searchOf(path) ?? {});
  // only the page's period counts: its filters narrow what it shows, not how many are in focus
  const period = parsed.success ? parsed.data.period : undefined;
  const resolved = resolveTasksSearch({ period }, settings, 'focus');
  // a new period's count keeps the last one shown until it arrives, so the figure never blanks
  return useQuery({ ...focusCountQuery(api, resolved, now), placeholderData: keepPreviousData })
    .data;
}

// ---------------------------------------------------------------------------------------------
// Calendar's figure and the meeting card: both from today's meetings (Home's query and its idea
// of a meeting), each re-rendering itself on the minute and nothing else in the sidebar.

/** A meeting with a link shows the card from this long before its start until it starts. */
const CARD_BEFORE = 15 * 60_000;

/** Today's meetings still to start, soonest first, as of `now` (a minute clock's). */
function useMeetingsAhead(now: Date): Meeting[] {
  const api = useWorkspaceApi();
  const today = startOfToday(now);
  const events = useQuery(meetingsQuery(api, today)).data;
  // Worked out when the events or the minute change, not on every render: expanding each series
  // (meetingsOf) walks its rule from its first meeting, and the items render on every navigation
  return useMemo(() => {
    const tomorrow = DateTime.fromJSDate(startOfToday(now)).plus({ days: 1 }).toJSDate();
    return meetingsOf(events ?? [], now).filter(
      (meeting) => meeting.start > now && meeting.start < tomorrow,
    );
  }, [events, now]);
}

/**
 * Calendar, with the next meeting's start today at its end ("2:30 PM", in the user's time format):
 * none once the day's meetings have started.
 */
export function CalendarItem(props: PageItemProps) {
  const format = useFormat('minute');
  const next = useMeetingsAhead(format.now)[0];
  const at = next && format.formatTime(next.start);
  return <SidebarItem {...props} meta={at} metaLabel={at && `Next event at ${at}`} />;
}

/**
 * The meeting about to start, above the footer: from 15 minutes before a meeting with a link until
 * it starts, when it sinks away. Pressing it opens the meeting in the calendar's sheet; Join opens
 * its link.
 */
export function SidebarMeetingCard() {
  const { trpc } = useWorkspaceApi();
  const format = useFormat('minute');
  const openEntity = useOpenEntity();
  // through main, which checks the link (docs/security/untrusted-content.md)
  // a meeting link that can't be opened says so, rather than Join doing nothing
  const { mutate: openUrl } = useMutation({
    ...trpc.workspace.openUrl.mutationOptions(),
    onError: useMutationErrorToast("Couldn't open the meeting link"),
  });
  const now = format.now.getTime();
  const meeting = useMeetingsAhead(format.now).find(
    (m) => m.event.meetingUrl && m.start.getTime() - now <= CARD_BEFORE,
  );
  // it sinks away as the meeting starts, rather than vanishing (SidebarUpNext's exit)
  return (
    <AnimatePresence>
      {meeting && (
        <SidebarUpNext
          key={meeting.key}
          title={meeting.event.title}
          when={`${relativeTime(meeting.start.getTime() - now, now)} · ${format.formatTime(meeting.start)}`}
          color={
            resolveColor(meeting.event.color) ??
            resolveColor(meeting.event.calendar.color, 'green')!
          }
          onOpen={() =>
            openEntity({
              id: meeting.event.id,
              startAt: meeting.start,
              // a meeting of a series opens as that meeting
              originalStart: meeting.event.recurrenceRule ? meeting.originalStart : undefined,
            })
          }
          onJoin={() => openUrl({ url: meeting.event.meetingUrl! })}
        />
      )}
    </AnimatePresence>
  );
}
