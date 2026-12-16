import { useState } from 'react';
import { Calendar, Time, Projects, Duration } from '@renderer/components/ui/icons';
import { DateTime } from 'luxon';
import type { CalendarId } from '@common/ids';
import type { Calendar as CalendarRow, ProjectSummary, SettablePriority } from '@common/types';
import {
  CaptureBoxPicker,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icon,
  NO_PROJECT,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PRIORITY_LABELS,
  PriorityIcon,
  PriorityMenu,
  ProjectPickerItems,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useFormat,
} from '@renderer/components';
import { PickerSearchFilter } from '@renderer/features/search/components/picker-search';
import {
  toPickerProject,
  useProjectChoices,
} from '@renderer/features/tasks/hooks/use-project-options';

// The capture box's pickers (Figma 7675:50883): outline pills under the field showing what the
// text filled in or what was picked, each opening its picker. A pick wins over the text.

/**
 * The project the task or note goes in. The pill draws the one picked, as it was picked; its menu
 * offers the first page of open projects and what search finds as the user types.
 */
export function CaptureProjectPicker({
  value,
  onChange,
}: {
  value: ProjectSummary | null;
  onChange: (project: ProjectSummary | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const project = value && toPickerProject(value);
  return (
    <PickerSearchFilter>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <CaptureBoxPicker icon={Projects} iconColor={project?.color} muted={!project}>
              {project?.name ?? 'No project'}
            </CaptureBoxPicker>
          }
        />
        <DropdownMenuContent width="lg" align="start">
          <CaptureProjectItems
            value={value}
            onPick={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </PickerSearchFilter>
  );
}

function CaptureProjectItems({
  value,
  onPick,
}: {
  value: ProjectSummary | null;
  onPick: (project: ProjectSummary | null) => void;
}) {
  const { projects, searching } = useProjectChoices();
  return (
    <ProjectPickerItems
      projects={projects.map(toPickerProject)}
      searching={searching}
      value={value?.id ?? NO_PROJECT}
      // a row of the menu drawn here
      onValueChange={(id) => onPick(projects.find((p) => p.id === id) ?? null)}
    />
  );
}

/** A task's due date: "Today", "Tomorrow", "Jul 1", or "No date". */
export function CaptureDatePicker({
  value,
  onChange,
}: {
  value: Date | null;
  onChange: (date: Date | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const { now, formatDue } = useFormat();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <CaptureBoxPicker icon={Calendar} muted={!value}>
            {value ? formatDue(value) : 'No date'}
          </CaptureBoxPicker>
        }
      />
      <PopoverContent size="auto" align="start" aria-label="Due date">
        <DatePicker
          value={value ?? undefined}
          today={now}
          onChange={(date) => {
            onChange(date ?? null);
            setOpen(false);
          }}
          onClear={
            value
              ? () => {
                  onChange(null);
                  setOpen(false);
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}

export function CapturePriorityPicker({
  value,
  onChange,
}: {
  value: SettablePriority;
  onChange: (priority: SettablePriority) => void;
}) {
  return (
    <PriorityMenu
      priority={value}
      onPriorityChange={onChange}
      trigger={
        <CaptureBoxPicker icon={<PriorityIcon priority={value} size={12} decorative />}>
          {PRIORITY_LABELS[value]}
        </CaptureBoxPicker>
      }
    />
  );
}

/** The calendars an event can be added to: the local ones (synced calendars are read-only). */
export function CaptureCalendarPicker({
  calendars,
  value,
  onChange,
}: {
  calendars: readonly CalendarRow[];
  value: CalendarId | undefined;
  onChange: (calendarId: CalendarId) => void;
}) {
  const calendar = calendars.find((c) => c.id === value) ?? calendars[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <CaptureBoxPicker icon={Calendar} iconColor={calendar?.color ?? undefined}>
            {calendar?.name ?? 'Calendar'}
          </CaptureBoxPicker>
        }
      />
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={calendar?.id}
          onValueChange={(id) => onChange(id as CalendarId)}
        >
          {calendars.map((c) => (
            <DropdownMenuRadioItem key={c.id} value={c.id}>
              {c.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// every half hour of the day, in minutes after midnight
const TIMES = Array.from({ length: 48 }, (_, index) => index * 30);

/** An event's start: "Today, 3:00 PM", opening the date picker with a time. */
export function CaptureStartPicker({
  value,
  onDateChange,
  onTimeChange,
}: {
  value: Date;
  onDateChange: (date: Date) => void;
  onTimeChange: (minutes: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const { now, formatDue, formatTime } = useFormat();
  const day = DateTime.fromJSDate(value).startOf('day');
  const minutes = DateTime.fromJSDate(value).diff(day, 'minutes').minutes;
  const times = TIMES.includes(minutes) ? TIMES : [...TIMES, minutes].sort((a, b) => a - b);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <CaptureBoxPicker icon={Time}>
            {formatDue(value)}, {formatTime(value)}
          </CaptureBoxPicker>
        }
      />
      <PopoverContent size="auto" align="start" aria-label="Date and time">
        <DatePicker
          value={day.toJSDate()}
          today={now}
          onChange={(date) => {
            if (date) onDateChange(date);
          }}
          time={
            <Select value={String(minutes)} onValueChange={(next) => onTimeChange(Number(next))}>
              <SelectTrigger aria-label="Time">
                <Icon icon={Time} />
                <SelectValue>{formatTime(value)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {times.map((time) => (
                  <SelectItem key={time} value={String(time)}>
                    {formatTime(day.plus({ minutes: time }).toJSDate())}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      </PopoverContent>
    </Popover>
  );
}

const LENGTHS = [15, 30, 45, 60, 90, 120];

const lengthLabel = (minutes: number) =>
  minutes < 60
    ? `${minutes} min`
    : minutes % 60 === 0
      ? `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`
      : `${minutes / 60} hours`;

/** How long an event lasts: "30 min", "1 hour". */
export function CaptureLengthPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (minutes: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<CaptureBoxPicker icon={Duration}>{lengthLabel(value)}</CaptureBoxPicker>}
      />
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={String(value)} onValueChange={(v) => onChange(Number(v))}>
          {LENGTHS.map((minutes) => (
            <DropdownMenuRadioItem key={minutes} value={String(minutes)}>
              {lengthLabel(minutes)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
