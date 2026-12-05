import type { Command } from './commands';
import { useCommands } from './KeyboardProvider';
import { inArrowWidget } from './widgets';

/** The calendar's views, as its keys name them (the calendar page's `view` param). */
export type CalendarKeyView = 'day' | 'week' | 'month';

/**
 * What the calendar page does for its keys: the same functions its header's buttons call, so a
 * key and its button can never differ. An action left out registers no command.
 */
export interface CalendarCommandActions {
  /** Today */
  today?: () => void;
  /** ‹ and ›: the range before (-1) or after (1) the one shown */
  step?: (direction: -1 | 1) => void;
  /** the view switch */
  setView?: (view: CalendarKeyView) => void;
  /** New, Event */
  newEvent?: () => void;
}

const VIEWS: { view: CalendarKeyView; title: string }[] = [
  { view: 'day', title: 'Day view' },
  { view: 'week', title: 'Week view' },
  { view: 'month', title: 'Month view' },
];

/**
 * The calendar's commands (`calendar.*`), in the `calendar` scope: the page registers them while
 * mounted, and wraps itself in `<KeyScope name="calendar" ambient>`, so they work wherever focus
 * was left, outside another region.
 */
export function calendarCommands(actions: CalendarCommandActions): Command[] {
  const { today, step, setView, newEvent } = actions;
  const command = (
    id: string,
    title: string,
    run: () => void,
    enabled?: Command['enabled'],
  ): Command => ({ id, title, scope: 'calendar', run: () => run(), enabled });
  // ← and → are the view switch's and the month's own while focus is in one
  const steps = () => !inArrowWidget(document.activeElement);
  return [
    ...(today ? [command('calendar.today', 'Today', today)] : []),
    ...(step
      ? [
          command('calendar.previous', 'Previous', () => step(-1), steps),
          command('calendar.next', 'Next', () => step(1), steps),
        ]
      : []),
    ...(setView
      ? VIEWS.map(({ view, title }) => command(`calendar.view.${view}`, title, () => setView(view)))
      : []),
    ...(newEvent ? [command('calendar.newEvent', 'New event', newEvent)] : []),
  ];
}

/** Registers `calendarCommands(actions)` while the component is mounted. */
export function useCalendarCommands(actions: CalendarCommandActions): void {
  useCommands(calendarCommands(actions));
}
