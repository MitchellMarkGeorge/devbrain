import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { Heading } from '../../layout/Heading';
import { Button } from '../../ui/Button';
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
 * Figma: v2 Screens › Trash & Settings › "Settings (general)" (7158:10515, light 7426:45491) and
 * "Settings (data & storage)" (7158:11416), since split into a page per section. The settings'
 * sidebar takes the app's place: Back to app, then the sections the open workspace owns (Current
 * workspace) apart from those every workspace shares (All workspaces). A section's page is a 720px
 * column, 48px down: its 30px heading, what it covers 6px under it, 32px, then the groups 32px
 * apart.
 */

/** The window: the settings' sidebar, then the section's column with its heading and lead. */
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
    <ScreenFrame sidebar={<DemoSettingsSidebar active={section} />} title="Settings">
      <PageContent layout="document">
        <Heading level={1}>{section}</Heading>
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

const START_PAGES = [
  { value: 'home', label: 'Home' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'calendar', label: 'Calendar' },
];

function General() {
  const [colour, setColour] = useState<Swatch>('green');
  return (
    <SettingsPage section="General" description="This workspace’s name and colour.">
      <SettingsSection title="Workspace">
        <SettingsGroup>
          <SettingsRow
            label="Workspace name"
            description="Shown in the sidebar and the window title."
            control={
              <Input
                defaultValue="SurveyMonkey"
                aria-label="Workspace name"
                style={{ width: 240 }}
              />
            }
          />
          <SettingsRow
            label="Workspace colour"
            description="Colours the workspace tile."
            control={
              <SwatchPicker
                value={colour}
                onValueChange={setColour}
                aria-label="Workspace colour"
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Delete">
        <SettingsGroup>
          <SettingsRow
            danger
            label="Delete workspace"
            description="Deletes its tasks, notes and projects from this Mac. This can’t be undone."
            control={<Button variant="destructive">Delete workspace…</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}

function Preferences() {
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
            control={<ThemePicker defaultValue="dark" />}
          />
          <SettingsRow
            label="Time format"
            description="Used for times across DevBrain."
            control={
              <ToggleGroup
                size="sm"
                aria-label="Time format"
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
              <Select items={START_PAGES} defaultValue="home">
                <SelectTrigger size="sm" aria-label="Start page" />
                <SelectContent>
                  {START_PAGES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
            control={<Switch defaultChecked aria-label="Ask before moving to trash" />}
          />
          <SettingsRow
            label="Ask before deleting permanently"
            description="Confirm before deleting from the trash."
            control={<Switch defaultChecked aria-label="Ask before deleting permanently" />}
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
          {/* Figma's SettingsDataFolder: the path as the row's value, then the button */}
          <SettingsRow
            label="Data folder"
            description="Where DevBrain keeps your workspaces."
            value="~/DevBrain"
            control={<Button>Show in Finder</Button>}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Reset">
        <SettingsGroup>
          <SettingsRow
            label="Reset settings"
            description="Puts every setting back to its default, in every workspace. Your data is kept."
            control={<Button>Reset Settings</Button>}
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
            control={<Button>Choose File</Button>}
          />
          <SettingsRow
            label="Import notes"
            description="From Markdown files."
            control={<Button>Choose File</Button>}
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

/** General, the open workspace's: its name and colour, and the danger zone */
export const GeneralSettings: Story = { name: 'General', render: () => <General /> };

/** Preferences, every workspace's: appearance, start page, launching, time format, confirmations */
export const PreferencesSettings: Story = { name: 'Preferences', render: () => <Preferences /> };

/** Preferences in the dark theme: the theme as three small windows, Dark ringed */
export const PreferencesDark: Story = {
  name: 'Preferences (dark)',
  render: () => <Preferences />,
  globals: { theme: 'dark' },
};

/** Import & export, the open workspace's: tasks and notes in and out */
export const ImportExportSettings: Story = {
  name: 'Import & export',
  render: () => <ImportExport />,
};

/** Data & storage, every workspace's: the data folder, then Reset settings */
export const DataStorage: Story = { name: 'Data & storage', render: () => <DataAndStorage /> };
