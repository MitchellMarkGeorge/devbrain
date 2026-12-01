import { DateTime } from 'luxon';
import {
  ColourBar,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  resolveColor,
  useFormat,
} from '@renderer/components';
import { PickerTitle } from '@renderer/features/search/components/picker-search';
import type { EventLinkRow } from '../../hooks/use-event-link-rows';
import type { EventLink } from '@renderer/shared/lib/calendar/link-occurrences';
import { dayText } from '../../hooks/use-event-actions';

/**
 * A link picker's Events group (`useEventLinkRows`): each occurrence or one-off with its colour, its
 * title and its day ("Tue, Jun 23"; with the year when it is not this year's), picking the link the
 * row names. Nothing when there are no rows.
 */
export function EventLinkGroup({
  rows,
  onPick,
}: {
  rows: readonly EventLinkRow[];
  onPick: (link: EventLink) => void;
}) {
  const { now, formatDate } = useFormat();
  if (rows.length === 0) return null;
  const thisYear = DateTime.fromJSDate(now).year;
  const dayOf = (day: Date) =>
    DateTime.fromJSDate(day).year === thisYear ? dayText(day) : formatDate(day);
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Events</DropdownMenuLabel>
      {rows.map((row) => (
        <DropdownMenuItem
          key={row.key}
          icon={
            <ColourBar color={resolveColor(row.entity.color, 'green') ?? 'green'} height={14} />
          }
          label={row.entity.title}
          meta={dayOf(row.day)}
          onClick={() => onPick(row.link)}
        >
          <PickerTitle row={row} title={row.entity.title} />
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  );
}
