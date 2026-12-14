import { Fragment, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  CalendarDate,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Today,
} from '@renderer/components/ui/icons';
import type { Calendar } from '@common/types';
import {
  Button,
  Calendar as MonthCalendar,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormat,
  useWorkspaceShell,
  SwatchDot,
  resolveColor,
} from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { trpc } from '@renderer/ipc';
import { useCommandShortcut } from '@renderer/keyboard';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useSetWorkspaceSetting } from '@renderer/shared/hooks/use-set-workspace-setting';
import { monthTitle, type DayRange } from '../../lib/range';
import type { CalendarViewParam } from '../../api/search';
import styles from './CalendarHeader.module.css';

const VIEW_ITEMS: { value: CalendarViewParam; label: string; command: string }[] = [
  { value: 'day', label: 'Day', command: 'calendar.view.day' },
  { value: 'week', label: 'Week', command: 'calendar.view.week' },
  { value: 'month', label: 'Month', command: 'calendar.view.month' },
];

// a view's item in the view menu, with the key the keymap binds to it
function ViewItem({ item }: { item: (typeof VIEW_ITEMS)[number] }) {
  const keys = useCommandShortcut(item.command, { as: 'menu' });
  return (
    <DropdownMenuRadioItem value={item.value} icon={CalendarDate} shortcut={keys}>
      {item.label}
    </DropdownMenuRadioItem>
  );
}

const STEP_LABELS: Record<CalendarViewParam, [string, string]> = {
  month: ['Previous month', 'Next month'],
  week: ['Previous week', 'Next week'],
  day: ['Previous day', 'Next day'],
};

/**
 * How much of the header fits its width:
 *
 * - `full`: "November 2026", ‹ Today ›, then "To schedule n", Filter and "Week ⌄";
 * - `compact`: "Nov 2026", To schedule as its icon and count, and Filter as its icon alone (a
 *   sheet open beside a narrow window).
 *
 * The step frees room before the header's two sides would meet; the month is never cut.
 */
export type CalendarHeaderLayout = 'full' | 'compact';

/** The layout for a toolbar `width` pixels wide (its 24px sides included). */
export function headerLayout(width: number): CalendarHeaderLayout {
  return width >= 600 ? 'full' : 'compact';
}

/**
 * The toolbar's start: the month shown, as a button whose popover is the month (the days shown on
 * a band; a day picked moves the page to it), then ‹ Today ›.
 */
export function CalendarHeaderStart({
  date,
  view,
  shown,
  firstDay,
  layout = 'full',
  onDateChange,
  onStep,
  onToday,
}: {
  date: Date;
  view: CalendarViewParam;
  /** the days the grid shows: the band in the month's popover, in the week and day views */
  shown: DayRange;
  firstDay: 0 | 1;
  layout?: CalendarHeaderLayout;
  onDateChange: (day: Date) => void;
  onStep: (direction: -1 | 1) => void;
  onToday: () => void;
}) {
  const { now } = useFormat();
  const [open, setOpen] = useState(false);
  const [previous, next] = STEP_LABELS[view];
  const band =
    view === 'month'
      ? undefined
      : { from: shown.start, to: DateTime.fromJSDate(shown.end).minus({ days: 1 }).toJSDate() };
  return (
    <div className={styles.start}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              trailingIcon={ChevronDown}
              className={styles.month}
              data-testid="calendar-month"
            >
              {monthTitle(date, layout === 'full' ? 'long' : 'short')}
            </Button>
          }
        />
        <PopoverContent size="auto" className={styles.monthPopover} aria-label="Go to a day">
          <MonthCalendar
            mode="single"
            today={now}
            defaultMonth={date}
            weekStartsOn={firstDay}
            band={band}
            onSelect={(day) => {
              if (!day) return;
              setOpen(false);
              onDateChange(day);
            }}
          />
        </PopoverContent>
      </Popover>
      <div className={styles.stepper}>
        <IconButton icon={ChevronLeft} label={previous} onClick={() => onStep(-1)} />
        <Button onClick={onToday}>Today</Button>
        <IconButton icon={ChevronRight} label={next} onClick={() => onStep(1)} />
      </div>
    </div>
  );
}

/**
 * The toolbar's end: what the page puts first ("To schedule n"), Filter, then the view as a button whose menu lists the views and Go to today,
 * each with its key (D, W, M, T): the keys are how it is mostly changed, and the menu keeps the
 * header quiet.
 */
export function CalendarHeaderEnd({
  view,
  calendars,
  showTasks,
  onlyScheduledTasks = false,
  layout = 'full',
  onViewChange,
  onToday,
  children,
}: {
  view: CalendarViewParam;
  /** before Filter: "To schedule n", in the week and day views */
  children?: ReactNode;
  calendars: readonly Calendar[];
  /** the workspace's "Tasks" filter: tasks are drawn on the day they're due */
  showTasks: boolean;
  /** the workspace's "Only scheduled" filter: of the tasks, only the time scheduled for them */
  onlyScheduledTasks?: boolean;
  layout?: CalendarHeaderLayout;
  onViewChange: (view: CalendarViewParam) => void;
  onToday: () => void;
}) {
  const todayKeys = useCommandShortcut('calendar.today', { as: 'menu' });
  return (
    <div className={styles.end}>
      {children}
      <CalendarFilterMenu
        calendars={calendars}
        showTasks={showTasks}
        onlyScheduledTasks={onlyScheduledTasks}
        display={layout === 'full' ? 'label' : 'icon'}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button trailingIcon={ChevronDown} aria-label={`View: ${VIEW_LABEL[view]}`}>
              {VIEW_LABEL[view]}
            </Button>
          }
        />
        <DropdownMenuContent
          align="end"
          width="sm"
          aria-label="View"
          data-testid="calendar-view-menu"
        >
          <DropdownMenuRadioGroup
            value={view}
            onValueChange={(value) => onViewChange(value as CalendarViewParam)}
          >
            {VIEW_ITEMS.map((item) => (
              <ViewItem key={item.value} item={item} />
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={Today} shortcut={todayKeys} onClick={onToday}>
            Go to today
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const VIEW_LABEL = Object.fromEntries(VIEW_ITEMS.map((item) => [item.value, item.label])) as Record<
  CalendarViewParam,
  string
>;

/** The Filter button's value: which calendars show. */
export function filterValue(calendars: readonly Calendar[]): string {
  const shown = calendars.filter((calendar) => calendar.visible);
  if (shown.length === calendars.length) return 'All calendars';
  if (shown.length === 0) return 'None';
  if (shown.length === 1) return shown[0].name;
  return `${shown.length} calendars`;
}

/** The calendars the menu lists, grouped: the local ones, then each synced account's. */
export function filterGroups(calendars: readonly Calendar[]): Calendar[][] {
  const local = calendars.filter((calendar) => calendar.sourceId === null);
  const bySource = new Map<string, Calendar[]>();
  for (const calendar of calendars) {
    // an unticked synced calendar isn't synced at all: Choose Calendars brings it back
    if (calendar.sourceId === null || !calendar.selected) continue;
    bySource.set(calendar.sourceId, [...(bySource.get(calendar.sourceId) ?? []), calendar]);
  }
  return [local, ...bySource.values()].filter((group) => group.length > 0);
}

/**
 * "Filter: All calendars" (Figma `7424:42573`): every calendar with its colour's dot and a tick
 * while it shows, by
 * where it comes from ("On this Mac", "On this PC" or "On this computer" by platform, "Google
 * Calendar" with its account on the right), then Tasks (the tasks due each day and the time
 * scheduled for them) and Only scheduled (that time alone, so the all-day row holds events), then
 * Show all. Core keeps each calendar's visibility (`calendars.setVisible`) and the workspace's own
 * settings whether tasks show (`workspace.setSetting`, `calendar.showTasks` and
 * `calendar.onlyScheduledTasks`), not the URL.
 */
export function CalendarFilterMenu({
  calendars,
  showTasks,
  onlyScheduledTasks = false,
  display = 'value',
}: {
  calendars: readonly Calendar[];
  showTasks: boolean;
  onlyScheduledTasks?: boolean;
  /** "Filter All calendars", "Filter", or the icon alone */
  display?: 'value' | 'label' | 'icon';
}) {
  const { size } = useWorkspaceShell();
  const { computer } = usePlatformWords();
  const integrations = useQuery(trpc.integrations.list.queryOptions()).data;
  const showError = useMutationErrorToast('Couldn’t change the calendars shown');
  const setVisible = useMutation(
    trpc.calendars.setVisible.mutationOptions({ onError: (e) => showError(e) }),
  );
  const setSetting = useSetWorkspaceSetting();
  const setShowTasks = (value: boolean) => void setSetting({ path: 'calendar.showTasks', value });
  const setOnlyScheduled = (value: boolean) =>
    void setSetting({ path: 'calendar.onlyScheduledTasks', value });
  const groups = filterGroups(calendars);
  const listed = groups.flat();
  // something is hidden: the Filter draws pressed wherever its value doesn't show
  const active = !showTasks || onlyScheduledTasks || listed.some((calendar) => !calendar.visible);
  const accountOf = (calendar: Calendar) =>
    integrations?.find((integration) =>
      integration.sources.some((source) => source.id === calendar.sourceId),
    )?.accountLabel;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          display === 'icon' ? (
            <Button
              size="icon"
              icon={Filter}
              aria-label={`Filter: ${filterValue(listed)}`}
              data-pressed={active ? '' : undefined}
            />
          ) : (
            <Button
              icon={Filter}
              value={filterValue(listed)}
              hideValue={display === 'label' || size === 'compact'}
              active={active}
            >
              Filter
            </Button>
          )
        }
      />
      <DropdownMenuContent
        align="start"
        width="sm"
        aria-label="Filter"
        data-testid="calendar-filter"
      >
        {groups.map((group, index) => {
          const account = group[0].sourceId === null ? null : accountOf(group[0]);
          return (
            <Fragment key={group[0].sourceId ?? 'local'}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                <DropdownMenuLabel className={styles.groupLabel}>
                  {group[0].sourceId === null ? (
                    `On ${computer}`
                  ) : (
                    <>
                      Google Calendar
                      {account && <span className={styles.groupAccount}>{account}</span>}
                    </>
                  )}
                </DropdownMenuLabel>
                {group.map((calendar) => (
                  <DropdownMenuCheckboxItem
                    key={calendar.id}
                    icon={<SwatchDot color={resolveColor(calendar.color, 'green')!} />}
                    checked={calendar.visible}
                    closeOnClick={false}
                    onCheckedChange={(visible) => setVisible.mutate({ id: calendar.id, visible })}
                  >
                    {calendar.name}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            </Fragment>
          );
        })}
        {groups.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuGroup>
          {/* no colour of their own: an empty slot, so the label lines up with the calendars' */}
          <DropdownMenuCheckboxItem
            icon={<span aria-hidden />}
            checked={showTasks}
            closeOnClick={false}
            onCheckedChange={setShowTasks}
          >
            Tasks
          </DropdownMenuCheckboxItem>
          {/* of the tasks, only their scheduled time: none on the day it's due */}
          <DropdownMenuCheckboxItem
            icon={<span aria-hidden />}
            checked={onlyScheduledTasks}
            disabled={!showTasks}
            closeOnClick={false}
            onCheckedChange={setOnlyScheduled}
          >
            Only scheduled
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={
            showTasks && !onlyScheduledTasks && listed.every((calendar) => calendar.visible)
          }
          onClick={() => {
            if (!showTasks) setShowTasks(true);
            if (onlyScheduledTasks) setOnlyScheduled(false);
            for (const calendar of listed) {
              if (!calendar.visible) setVisible.mutate({ id: calendar.id, visible: true });
            }
          }}
        >
          Show all
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
