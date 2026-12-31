import {
  type SettablePriority,
  TaskPriority,
  type AppSettings,
  type ReminderLead,
} from '@common/types';
import {
  Button,
  PRIORITY_LABELS,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '@renderer/components';
import { SettingSelect, SettingSwitch, SettingToggle, type Option } from './controls';
import { useSetSetting } from '../hooks/use-set-setting';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { useNotificationTest } from '@renderer/shared/hooks/use-notification-test';

// Settings › Tasks and › Calendar (pages.md "Settings"; the calendar's Reminders section is not
// in it yet): each row writes its one setting through `settings.set`, optimistically.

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
  const tasks = useSettings().tasks;
  const set = useSetSetting();
  return (
    <>
      <SettingsSection title="New tasks">
        <SettingsGroup>
          <SettingsRow
            label="Priority"
            description="Given to a new task."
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
            label="Due date"
            description="Given to a new task."
            control={
              <SettingSelect
                label="Default due date"
                value={tasks.defaultDueDate}
                options={DUE_DATES}
                onChange={(value) => set({ path: 'settings.tasks.defaultDueDate', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection
        title="New subtasks"
        description="What a subtask starts with from its parent. You can change each on the subtask afterwards."
      >
        <SettingsGroup>
          <SettingsRow
            label="Project"
            description="Put a new subtask in its parent's project."
            control={
              <SettingSwitch
                label="Subtasks take their parent's project"
                checked={tasks.subtaskInheritanceRules.project}
                onChange={(value) =>
                  set({ path: 'settings.tasks.subtaskInheritanceRules.project', value })
                }
              />
            }
          />
          <SettingsRow
            label="Linked event or note"
            description="Link a new subtask to the event or note its parent is linked to."
            control={
              <SettingSwitch
                label="Subtasks take their parent's link"
                checked={tasks.subtaskInheritanceRules.link}
                onChange={(value) =>
                  set({ path: 'settings.tasks.subtaskInheritanceRules.link', value })
                }
              />
            }
          />
          <SettingsRow
            label="Due date"
            description="Give a new subtask its parent's due date."
            control={
              <SettingSwitch
                label="Subtasks take their parent's due date"
                checked={tasks.subtaskInheritanceRules.dueDate}
                onChange={(value) =>
                  set({ path: 'settings.tasks.subtaskInheritanceRules.dueDate', value })
                }
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Lists">
        <SettingsGroup>
          <SettingsRow
            label="View"
            description="How task lists open."
            control={
              <SettingToggle
                label="Default view"
                value={tasks.defaultView}
                options={VIEWS}
                onChange={(value) => set({ path: 'settings.tasks.defaultView', value })}
              />
            }
          />
          <SettingsRow
            label="Sort"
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
      <SettingsSection title="Focus">
        <SettingsGroup>
          <SettingsRow
            label="Period"
            description="The days Focus covers when you open it."
            control={
              <SettingSelect
                label="Focus period"
                value={tasks.focusPeriod}
                options={FOCUS_PERIODS}
                onChange={(value) => set({ path: 'settings.tasks.focusPeriod', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}

const WEEK_STARTS: readonly Option<CalendarSettings['firstDayOfWeek']>[] = [
  { value: 'sunday', label: 'Sunday' },
  { value: 'monday', label: 'Monday' },
];
const EVENT_LENGTHS: readonly Option<CalendarSettings['defaultEventDuration']>[] = [
  { value: '15m', label: '15 minutes' },
  { value: '30m', label: '30 minutes' },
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

/** Settings › Calendar: one group for the calendar itself, then its reminders. */
export function CalendarSettingsSection() {
  const { calendar, reminders } = useSettings();
  const set = useSetSetting();
  const notificationTest = useNotificationTest();
  return (
    <>
      <SettingsSection>
        <SettingsGroup>
          <SettingsRow
            label="View"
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
            label="Hide weekends"
            description="Monday to Friday only, in the week and month views."
            control={
              <SettingSwitch
                label="Hide weekends"
                checked={calendar.hideWeekends}
                onChange={(value) => set({ path: 'settings.calendar.hideWeekends', value })}
              />
            }
          />
          <SettingsRow
            label="Only scheduled tasks"
            description="Show a task only where you've scheduled time for it, not on the day it's due."
            control={
              <SettingSwitch
                label="Only scheduled tasks"
                checked={calendar.onlyScheduledTasks}
                onChange={(value) => set({ path: 'settings.calendar.onlyScheduledTasks', value })}
              />
            }
          />
          <SettingsRow
            label="Event length"
            description="Given to a new event."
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
      <SettingsSection title="Reminders">
        <SettingsGroup>
          <SettingsRow
            label="Remind me"
            description="Notify me before my own events and scheduled tasks start, and as they start, while DevBrain is running."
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
          <SettingsRow
            label="Test notification"
            description={
              <span role="status">
                {notificationTest.message ?? "Check that your computer shows DevBrain's reminders."}
              </span>
            }
            control={
              <Button disabled={notificationTest.sending} onClick={notificationTest.send}>
                Send test
              </Button>
            }
          />
          {notificationTest.hasSettings && (
            <SettingsRow
              label="Notification settings"
              description="Where your computer allows DevBrain's notifications."
              control={<Button onClick={notificationTest.openSettings}>Open</Button>}
            />
          )}
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}
