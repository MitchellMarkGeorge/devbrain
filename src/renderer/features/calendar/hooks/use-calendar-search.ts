import { useCallback } from 'react';
import { useFormat } from '@renderer/components';
import { calendarRoute } from '../api/route-api';
import {
  resolveCalendarSearch,
  type CalendarSearch,
  type ResolvedCalendarSearch,
} from '../api/search';
import { useSettings } from '@renderer/shared/hooks/use-settings';

/**
 * The calendar page's state from its URL, every missing param filled in, and the function that
 * changes it. A change replaces the history entry unless it asks to `push` one: the page does for
 * another date or view (Back returns to the week or view before). The sheet's own changes are
 * `useSheet`'s, which push.
 */
export interface SetSearchOptions {
  /** adds a history entry rather than replacing this one */
  push?: boolean;
}

export function useCalendarSearch(): {
  search: CalendarSearch;
  resolved: ResolvedCalendarSearch;
  setSearch: (patch: Partial<CalendarSearch>, options?: SetSearchOptions) => void;
} {
  const search = calendarRoute.useSearch();
  const navigate = calendarRoute.useNavigate();
  const settings = useSettings();
  const { now } = useFormat();
  const setSearch = useCallback(
    (patch: Partial<CalendarSearch>, options: SetSearchOptions = {}) =>
      navigate({
        search: (previous) => ({ ...previous, ...patch }),
        replace: !options.push,
      }),
    [navigate],
  );
  return { search, resolved: resolveCalendarSearch(search, settings, now), setSearch };
}
