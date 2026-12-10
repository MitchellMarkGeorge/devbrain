import type { Meta, StoryObj } from '@storybook/react-vite';
import { OpenFolder } from '../../ui/icons';
import { Stack } from '../../layout/Flex';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import { Input } from '../../ui/Input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../../ui/Select';
import { SwatchPicker } from '../../ui/SwatchPicker';
import { Switch } from '../../ui/Switch';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { SettingsGroup, SettingsRow, SettingsSection } from './SettingsGroup';

const START_PAGES = [
  { value: 'home', label: 'Home' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'calendar', label: 'Calendar' },
];

const meta = {
  title: 'Settings/SettingsGroup',
  component: SettingsGroup,
  args: {
    rows: [
      {
        label: 'Time format',
        description: 'Used for times across DevBrain.',
        control: (
          <ToggleGroup
            size="sm"
            aria-label="Time format"
            items={[
              { value: '12', label: '12 hour' },
              { value: '24', label: '24 hour' },
            ]}
          />
        ),
      },
      {
        label: 'Reopen last page',
        description: 'Open where you left off instead of the start page.',
        control: <Switch defaultChecked aria-label="Reopen last page" />,
      },
      {
        label: 'Launch at login',
        description: 'Open DevBrain when you log in.',
        control: <Switch aria-label="Launch at login" />,
      },
    ],
  },
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SettingsGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A card of 56px rows, parted by hairlines inset from its sides. */
export const Default: Story = { globals: { theme: 'dark' } };

export const DefaultLight: Story = { name: 'Default (light)', globals: { theme: 'light' } };

/** Every kind of row a section's page has, under their groups' names. */
function Groups() {
  return (
    <Stack gap="8">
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
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Workspace">
        <SettingsGroup>
          <SettingsRow
            label="Name"
            description="Shown in the sidebar and the window’s title."
            control={<Input defaultValue="SurveyMonkey" aria-label="Name" style={{ width: 220 }} />}
          />
          <SettingsRow
            label="Colour"
            description="Colours the workspace’s tile."
            control={<SwatchPicker defaultValue="green" />}
          />
          <SettingsRow
            label="Folder"
            description="~/DevBrain/SurveyMonkey"
            control={
              <Button size="sm" icon={OpenFolder}>
                Show in Finder
              </Button>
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
            control={
              <Button size="sm" variant="destructive">
                Delete workspace…
              </Button>
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </Stack>
  );
}

/** A select, a switch, a field, swatches, a default button and a danger row, by group. */
export const SectionPage: Story = {
  name: 'Groups and their rows',
  args: { rows: undefined },
  render: () => <Groups />,
  globals: { theme: 'dark' },
};

export const SectionPageLight: Story = {
  name: 'Groups and their rows (light)',
  args: { rows: undefined },
  render: () => <Groups />,
  globals: { theme: 'light' },
};

const CALENDARS = [
  { name: 'Work', color: 'green', on: true, primary: true, events: '112 events' },
  { name: 'Team events', color: 'blue', on: true, events: '34 events' },
  { name: 'Holidays in United Kingdom', color: 'red', on: false, events: 'Hidden' },
] as const;

/** Compact rows with something before the label: Google Calendar's calendars. */
export const Compact: Story = {
  name: 'Compact, with a colour bar',
  args: { rows: undefined },
  render: () => (
    <SettingsSection title="Calendars">
      <SettingsGroup>
        {CALENDARS.map((c) => (
          <SettingsRow
            key={c.name}
            compact
            leading={<ColourBar color={c.color} height={18} />}
            label={c.name}
            value={c.events}
            control={<Switch defaultChecked={c.on} aria-label={c.name} />}
          />
        ))}
      </SettingsGroup>
    </SettingsSection>
  ),
  globals: { theme: 'dark' },
};
