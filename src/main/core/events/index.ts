// The events area: what other areas and the IPC layer import.
export {
  getEvent,
  getEventInstance,
  getEventsByIds,
  listEventsForCalendar,
  listMeetings,
  type CalendarRead,
} from './queries';
export {
  createEvent,
  deleteEvent,
  deleteOccurrence,
  updateEvent,
  updateOccurrence,
  type EventWrite,
} from './commands';
export type {
  CalendarRangeOptions,
  CreateEventOptions,
  EventChange,
  FetchHistory,
  OccurrenceRef,
  OccurrenceScope,
  UpdateEventOptions,
} from './types';
