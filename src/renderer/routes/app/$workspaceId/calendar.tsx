import { createFileRoute } from '@tanstack/react-router';
import { CalendarPage } from '@renderer/features/calendar/page/CalendarPage';
import { calendarLoaderDeps, loadCalendar } from '@renderer/features/calendar/api/loaders';
import { calendarSearchSchema } from '@renderer/features/calendar/api/search';

// The calendar: week, day or month from the URL (?view=month&date=2026-06-22), and the sheet at
// ?sheet=evt_… (with ?originalStart= for one meeting of a series), ?sheet=tsk_… or ?sheet=nte_….
export const Route = createFileRoute('/app/$workspaceId/calendar')({
  validateSearch: calendarSearchSchema,
  loaderDeps: calendarLoaderDeps,
  loader: ({ context, deps, preload }) => loadCalendar({ ...context, preload }, deps),
  component: CalendarPage,
});
