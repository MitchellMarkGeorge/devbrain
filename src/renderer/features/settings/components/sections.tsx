import { useSuspenseQuery } from '@tanstack/react-query';
import {
  type SettablePriority,
  TaskPriority,
  type AppSettings,
  type ReminderLead,
} from '@common/types';
import { PRIORITY_LABELS, SettingsGroup, SettingsRow, SettingsSection } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { SettingSelect, SettingSwitch, SettingToggle, type Option } from './controls';
import { useSetSetting } from '../hooks/use-set-setting';

// Settings › Tasks and › Calendar (Figma `7158:10842`, `7158:11133`; the calendar's Reminders
// section is not in Figma yet): each row writes its one setting through `settings.set`,
// optimistically.

type Tasks = AppSettings['tasks'];
type CalendarSettings = AppSettings['calendar'];

const SORTS: readonly Option<Tasks['defaultSort']>[] = [
  { value: 'priority', label: 'Priority' },
  { value: 'dueDate', label: 'Due date' },
  { value: 'status', label: 'Status' },
];
const PRIORITIES: readonly Option<`${SettablePriority}`>[] = (
  [TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW] as const
).map((priority) => ({ value: `${priority}` as const, label: PRIORITY_LABELS[priority] }));
const DUE_DATES: readonly Option<Tasks['defaultDueDate']>[] = [
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'nextWeek', label: 'Next week' },
  { value: 'none', label: 'None' },
];
const VIEWS: readonly Option<Tasks['defaultView']>[] = [
  { value: 'list', label: 'List' },
  { value: 'group', label: 'Grouped' },
  { value: 'board', label: 'Board' },
];
const FOCUS_PERIODS: readonly Option<Tasks['focusPeriod']>[] = [
  { value: '7days', label: 'Next 7 days' },
  { value: '14days', label: 'Next 14 days' },
  { value: 'week', label: 'This week' },
];

export function TasksSettings() {
  const tasks = useSuspenseQuery(trpc.settings.get.queryOptions()).data.tasks;
  const set = useSetSetting();
  return (
    <>
      <SettingsSection title="Defaults">
        <SettingsGroup>
          <SettingsRow
            label="Default sort"
            description="How task lists are ordered."
            control={
              <SettingSelect
                label="Default sort"
                value={tasks.defaultSort}
                options={SORTS}
                onChange={(value) => set({ path: 'settings.tasks.defaultSort', value })}
              />
            }
          />
          <SettingsRow
            label="Default priority"
            description="Given to new tasks."
            control={
              <SettingSelect
                label="Default priority"
                value={`${tasks.defaultPriority}`}
                options={PRIORITIES}
                onChange={(value) =>
                  set({
                    path: 'settings.tasks.defaultPriority',
                    value: Number(value) as SettablePriority,
                  })
                }
              />
            }
          />
          <SettingsRow
            label="Default due date"
            description="Given to new tasks."
            control={
              <SettingSelect
                label="Default due date"
                value={tasks.defaultDueDate}
                options={DUE_DATES}
                onChange={(value) => set({ path: 'settings.tasks.defaultDueDate', value })}
              />
            }
          />
          <SettingsRow
            label="Default view"
            description="How task lists open."
            control={
              <SettingSelect
                label="Default view"
                value={tasks.defaultView}
                options={VIEWS}
                onChange={(value) => set({ path: 'settings.tasks.defaultView', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Focus">
        <SettingsGroup>
          <SettingsRow
            label="Focus period"
            description="The days Focus covers when you open it."
            control={
              <SettingToggle
                label="Focus period"
                value={tasks.focusPeriod}
                options={FOCUS_PERIODS}
                onChange={(value) => set({ path: 'settings.tasks.focusPeriod', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="General">
        <SettingsGroup>
          <SettingsRow
            label="Show completed tasks"
            description="Keep finished tasks in lists."
            control={
              <SettingSwitch
                label="Show completed tasks"
                checked={tasks.showCompletedTasks}
                onChange={(value) => set({ path: 'settings.tasks.showCompletedTasks', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}

const WEEK_STARTS: readonly Option<CalendarSettings['firstDayOfWeek']>[] = [
  { value: 'monday', label: 'Monday' },
  { value: 'sunday', label: 'Sunday' },
];
const EVENT_LENGTHS: readonly Option<CalendarSettings['defaultEventDuration']>[] = [
  { value: '15m', label: '15 min' },
  { value: '30m', label: '30 min' },
  { value: '1h', label: '1 hour' },
];
const CALENDAR_VIEWS: readonly Option<CalendarSettings['defaultView']>[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

const REMINDER_LEADS: readonly Option<ReminderLead>[] = [
  { value: '5m', label: '5 min before' },
  { value: '10m', label: '10 min before' },
  { value: '15m', label: '15 min before' },
  { value: '30m', label: '30 min before' },
];

export function CalendarSettingsSection() {
  const { calendar, reminders } = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const set = useSetSetting();
  return (
    <>
      <SettingsSection title="Time">
        <SettingsGroup>
          <SettingsRow
            label="Week starts on"
            description="The first day of the week in calendars."
            control={
              <SettingToggle
                label="Week starts on"
                value={calendar.firstDayOfWeek}
                options={WEEK_STARTS}
                onChange={(value) => set({ path: 'settings.calendar.firstDayOfWeek', value })}
              />
            }
          />
          <SettingsRow
            label="Default event length"
            description="Given to new events."
            control={
              <SettingSelect
                label="Default event length"
                value={calendar.defaultEventDuration}
                options={EVENT_LENGTHS}
                onChange={(value) => set({ path: 'settings.calendar.defaultEventDuration', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Display">
        <SettingsGroup>
          <SettingsRow
            label="Default view"
            description="How the calendar opens."
            control={
              <SettingSelect
                label="Default calendar view"
                value={calendar.defaultView}
                options={CALENDAR_VIEWS}
                onChange={(value) => set({ path: 'settings.calendar.defaultView', value })}
              />
            }
          />
          <SettingsRow
            label="Hide weekends"
            description="Show Monday to Friday only in the week and month views."
            control={
              <SettingSwitch
                label="Hide weekends"
                checked={calendar.hideWeekends}
                onChange={(value) => set({ path: 'settings.calendar.hideWeekends', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Reminders">
        <SettingsGroup>
          <SettingsRow
            label="Remind me"
            description="Notify me before events and scheduled tasks start, and as they start, while DevBrain is running."
            control={
              <SettingSwitch
                label="Remind me"
                checked={reminders.enabled}
                onChange={(value) => set({ path: 'settings.reminders.enabled', value })}
              />
            }
          />
          <SettingsRow
            label="First reminder"
            description="How long before something starts."
            control={
              <SettingSelect
                label="First reminder"
                value={reminders.before}
                options={REMINDER_LEADS}
                onChange={(value) => set({ path: 'settings.reminders.before', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}
