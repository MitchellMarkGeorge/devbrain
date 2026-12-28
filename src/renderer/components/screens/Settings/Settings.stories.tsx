import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { Heading } from '../../layout/Heading';
import { Text } from '../../layout/Text';
import { Button } from '../../ui/Button';
import { OpenFolder } from '../../ui/icons';
import { Input } from '../../ui/Input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../../ui/Select';
import { SettingsGroup, SettingsRow, SettingsSection } from '../../settings/SettingsGroup';
import { ThemePicker } from '../../settings/ThemePicker';
import { PageContent } from '../../shell/Page';
import { SwatchPicker } from '../../ui/SwatchPicker';
import { Switch } from '../../ui/Switch';
import { ToggleGroup } from '../../ui/ToggleGroup';
import type { Swatch } from '../../types';
import { DemoSettingsSidebar, ScreenFrame, type SettingsSectionName } from '../Shell/AppFrame';

/*
 * Settings as the app draws it (pages.md "Settings" is the design). The settings' sidebar
 * takes the app's place: Back to app, then the sections the open workspace owns (Current
 * workspace) apart from those every workspace shares (All workspaces). A section's page is a 640px
 * column, 48px down (`PageContent layout="settings"`): its 24px title, what it covers 6px under it,
 * then its groups, 32px apart: each a card of rows (`SettingsGroup`).
 */

/** The window: the settings' sidebar, then the section's column with its title and lead. */
function SettingsPage({
  section,
  description,
  children,
}: {
  section: SettingsSectionName;
  description: string;
  children: ReactNode;
}) {
  return (
    <ScreenFrame
      sidebar={<DemoSettingsSidebar active={section} />}
      title={`Settings › ${section === 'Preferences' ? 'General' : section}`}
    >
      <PageContent layout="settings">
        <Heading level={1} variant="document">
          {section}
        </Heading>
        <p
          style={{
            margin: '6px 0 0',
            color: 'var(--muted-foreground)',
            font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
          }}
        >
          {description}
        </p>
        <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 32 }}>
          {children}
        </div>
      </PageContent>
    </ScreenFrame>
  );
}

/** A select: the default button with its value and a chevron, opening a menu of the choices. */
function DemoSelect({
  label,
  items,
  value,
}: {
  label: string;
  items: { value: string; label: string }[];
  value: string;
}) {
  return (
    <Select items={items} defaultValue={value}>
      <SelectTrigger aria-label={label} />
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const options = (...labels: string[]) => labels.map((label) => ({ value: label, label }));

/** A path under a row's label, in the mono face. */
const Path = ({ children }: { children: string }) => (
  <Text size="xs" mono style={{ overflowWrap: 'anywhere' }}>
    {children}
  </Text>
);

function General() {
  const [colour, setColour] = useState<Swatch>('green');
  return (
    <SettingsPage section="General" description="This workspace's name and color.">
      <SettingsSection title="Workspace">
        <SettingsGroup>
          <SettingsRow
            label="Name"
            description="Shown in the sidebar and the window's title."
            control={
              <Input
                defaultValue="SurveyMonkey"
                aria-label="Workspace name"
                style={{ width: 220 }}
              />
            }
          />
          <SettingsRow
            label="Color"
            description="Colors the workspace's tile."
            control={
              <SwatchPicker value={colour} onValueChange={setColour} aria-label="Workspace color" />
            }
          />
          <SettingsRow
            label="Folder"
            description={
              <Path>~/DevBrain/.dev/workspaces/wsp_01a262bc-8afe-7348-8dc2-2fe4c0b1d9e7</Path>
            }
            control={<Button icon={OpenFolder}>Show in Finder</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Delete">
        <SettingsGroup>
          <SettingsRow
            danger
            label="Delete workspace"
            description="Deletes its tasks, notes and projects from this Mac. This can't be undone."
            control={<Button variant="destructive">Delete workspace…</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function Preferences({ theme = 'dark' }: { theme?: 'dark' | 'light' }) {
  return (
    <SettingsPage
      section="Preferences"
      description="How DevBrain looks, opens and asks before it acts, in every workspace."
    >
      <SettingsSection title="Appearance">
        <SettingsGroup>
          <SettingsRow
            stacked
            label="Theme"
            description="Pick one, or follow your system."
            control={<ThemePicker defaultValue={theme} />}
          />
          <SettingsRow
            label="Time format"
            description="Used for times across DevBrain."
            control={
              <ToggleGroup
                aria-label="Time format"
                defaultValue="12"
                items={[
                  { value: '12', label: '12 hour' },
                  { value: '24', label: '24 hour' },
                ]}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Opening">
        <SettingsGroup>
          <SettingsRow
            label="Start page"
            description="The page DevBrain opens to."
            control={
              <DemoSelect
                label="Start page"
                value="Home"
                items={options('Home', 'Tasks', 'Projects', 'Notes', 'Calendar')}
              />
            }
          />
          <SettingsRow
            label="Reopen last page"
            description="Open where you left off instead of the start page."
            control={<Switch defaultChecked aria-label="Reopen last page" />}
          />
          <SettingsRow
            label="Launch at login"
            description="Open DevBrain when you log in."
            control={<Switch defaultChecked aria-label="Launch at login" />}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Confirmations">
        <SettingsGroup>
          <SettingsRow
            label="Ask before moving to trash"
            description="Confirm before a task, project or note goes to the trash."
            control={<Switch aria-label="Ask before moving to trash" />}
          />
          <SettingsRow
            label="Ask before deleting forever"
            description="Confirm before deleting from the trash."
            control={<Switch defaultChecked aria-label="Ask before deleting forever" />}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function TasksSettings() {
  return (
    <SettingsPage section="Tasks" description="How tasks are made and listed, in every workspace.">
      <SettingsSection title="New tasks">
        <SettingsGroup>
          <SettingsRow
            label="Priority"
            description="Given to a new task."
            control={
              <DemoSelect
                label="Default priority"
                value="Medium"
                items={options('High', 'Medium', 'Low')}
              />
            }
          />
          <SettingsRow
            label="Due date"
            description="Given to a new task."
            control={
              <DemoSelect
                label="Default due date"
                value="None"
                items={options('Today', 'Tomorrow', 'Next week', 'None')}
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
              <ToggleGroup
                aria-label="Default view"
                defaultValue="Grouped"
                items={options('List', 'Grouped', 'Board')}
              />
            }
          />
          <SettingsRow
            label="Sort"
            description="How task lists are ordered."
            control={
              <DemoSelect
                label="Default sort"
                value="Due date"
                items={options('Priority', 'Due date', 'Status')}
              />
            }
          />
          <SettingsRow
            label="Show completed tasks"
            description="Keep finished tasks in lists."
            control={<Switch aria-label="Show completed tasks" />}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Focus">
        <SettingsGroup>
          <SettingsRow
            label="Period"
            description="The days Focus covers when you open it."
            control={
              <DemoSelect
                label="Focus period"
                value="Next 7 days"
                items={options('Next 7 days', 'Next 14 days', 'This week')}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function CalendarSettings() {
  return (
    <SettingsPage section="Calendar" description="How the calendar looks, in every workspace.">
      <SettingsSection>
        <SettingsGroup>
          <SettingsRow
            label="View"
            description="How the calendar opens."
            control={
              <DemoSelect
                label="Default calendar view"
                value="Week"
                items={options('Day', 'Week', 'Month')}
              />
            }
          />
          <SettingsRow
            label="Week starts on"
            description="The first day of the week in calendars."
            control={
              <ToggleGroup
                aria-label="Week starts on"
                defaultValue="Monday"
                items={options('Sunday', 'Monday')}
              />
            }
          />
          <SettingsRow
            label="Hide weekends"
            description="Monday to Friday only, in the week and month views."
            control={<Switch aria-label="Hide weekends" />}
          />
          <SettingsRow
            label="Event length"
            description="Given to a new event."
            control={
              <DemoSelect
                label="Default event length"
                value="30 minutes"
                items={options('15 minutes', '30 minutes', '1 hour')}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function DataAndStorage() {
  return (
    <SettingsPage
      section="Data & storage"
      description="Where DevBrain keeps your workspaces, and putting its settings back."
    >
      <SettingsSection title="Storage">
        <SettingsGroup>
          <SettingsRow
            label="Data folder"
            description={<Path>~/DevBrain</Path>}
            control={<Button icon={OpenFolder}>Show in Finder</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Reset">
        <SettingsGroup>
          <SettingsRow
            label="Reset settings"
            description="Puts every setting back to its default, in every workspace. Your data is kept."
            control={<Button>Reset settings…</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function ImportExport() {
  return (
    <SettingsPage
      section="Import & export"
      description="Bring tasks and notes into this workspace, or save a copy of them."
    >
      <SettingsSection title="Import & export">
        <SettingsGroup>
          <SettingsRow
            label="Import tasks"
            description="From a CSV or JSON file."
            control={<Button>Choose file…</Button>}
          />
          <SettingsRow
            label="Import notes"
            description="From Markdown files."
            control={<Button>Choose files…</Button>}
          />
          <SettingsRow
            label="Export tasks"
            description="Download as CSV or JSON."
            control={<Button>Export</Button>}
          />
          <SettingsRow
            label="Export notes"
            description="Download as Markdown files."
            control={<Button>Export</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

const meta = {
  title: 'Screens/Settings/Settings',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** General, the open workspace's: its name, colour and folder, and deleting it */
export const GeneralSettings: Story = {
  name: 'General',
  render: () => <General />,
  globals: { theme: 'dark' },
};

/** General, every workspace's: the theme, time format, what it opens to, the confirmations */
export const PreferencesDark: Story = {
  name: 'General, all workspaces (dark)',
  render: () => <Preferences theme="dark" />,
  globals: { theme: 'dark' },
};

/** The same in the light theme */
export const PreferencesLight: Story = {
  name: 'General, all workspaces (light)',
  render: () => <Preferences theme="light" />,
  globals: { theme: 'light' },
};

/** Tasks, every workspace's: what a new task is given, how lists open, Focus's period */
export const Tasks: Story = { render: () => <TasksSettings />, globals: { theme: 'dark' } };

/** Calendar, every workspace's: one group, so no group name */
export const Calendar: Story = { render: () => <CalendarSettings />, globals: { theme: 'light' } };

/** Import & export, the open workspace's: tasks and notes in and out */
export const ImportExportSettings: Story = {
  name: 'Import & export',
  render: () => <ImportExport />,
};

/** Data & storage, every workspace's: the data folder, then Reset settings */
export const DataStorage: Story = {
  name: 'Data & storage',
  render: () => <DataAndStorage />,
  globals: { theme: 'dark' },
};
