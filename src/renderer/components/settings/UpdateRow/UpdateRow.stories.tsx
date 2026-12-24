import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { STORY_NOW, storyAgo } from '../../lib/story-dates';
import { Switch } from '../../ui/Switch';
import { SettingsGroup, SettingsRow, SettingsSection } from '../SettingsGroup';
import { UpdateRow, type UpdateState } from './UpdateRow';

const meta = {
  title: 'Settings/UpdateRow',
  component: UpdateRow,
  args: { currentVersion: '1.2.0', state: { type: 'idle', checkedAt: storyAgo(120) } },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 640 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UpdateRow>;

export default meta;
type Story = StoryObj<typeof meta>;

const STATES: { name: string; state: UpdateState }[] = [
  { name: 'Never checked', state: { type: 'idle', checkedAt: null } },
  { name: 'Up to date', state: { type: 'idle', checkedAt: storyAgo(120) } },
  { name: 'Checking', state: { type: 'checking' } },
  { name: 'Available', state: { type: 'available', version: '1.3.0', install: 'app' } },
  {
    name: 'Available, but DevBrain can’t install it itself',
    state: { type: 'available', version: '1.3.0', install: 'browser' },
  },
  { name: 'Download starting', state: { type: 'downloading', version: '1.3.0', percent: null } },
  { name: 'Downloading', state: { type: 'downloading', version: '1.3.0', percent: 45 } },
  { name: 'Ready', state: { type: 'ready', version: '1.3.0' } },
  { name: 'Restarting', state: { type: 'restarting', version: '1.3.0' } },
  { name: 'Check failed', state: { type: 'failed', step: 'check' } },
  { name: 'Download failed', state: { type: 'failed', step: 'download', version: '1.3.0' } },
  { name: 'Install failed', state: { type: 'failed', step: 'install', version: '1.3.0' } },
];

/** Up to date, as it is nearly always */
export const Default: Story = {
  render: (args) => (
    <SettingsGroup>
      <UpdateRow {...args} />
    </SettingsGroup>
  ),
};

/** Every state, each at the same height */
export const States: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {STATES.map(({ name, state }) => (
        <SettingsSection key={name} title={name}>
          <SettingsGroup>
            <UpdateRow currentVersion="1.2.0" state={state} />
          </SettingsGroup>
        </SettingsSection>
      ))}
    </div>
  ),
};

export const StatesDark: Story = {
  ...States,
  name: 'States (dark)',
  globals: { theme: 'dark' },
};

/** Reduced motion (the toolbar's Motion: Reduce): a download starting holds its bar still, dimmed. */
export const ReducedMotion: Story = {
  args: { state: { type: 'downloading', version: '1.3.0', percent: null } },
  render: (args) => (
    <SettingsGroup>
      <UpdateRow {...args} />
    </SettingsGroup>
  ),
  globals: { motion: 'reduce' },
};

/**
 * The whole thing, to click through: Check for updates finds 1.3.0. With "Update automatically" on
 * it downloads by itself; off, it waits for Download. Restart to update comes back as 1.3.0.
 */
export const Interactive: Story = {
  render: function Interactive() {
    const [current, setCurrent] = useState('1.2.0');
    const [automatic, setAutomatic] = useState(true);
    const [state, setState] = useState<UpdateState>({ type: 'idle', checkedAt: null });
    const version = '1.3.0';

    // each step leads to the next, as main's updater would report them
    useEffect(() => {
      const next = (): [UpdateState, number] | null => {
        switch (state.type) {
          case 'checking':
            if (current === version) return [{ type: 'idle', checkedAt: STORY_NOW }, 900];
            return [
              automatic
                ? { type: 'downloading', version, percent: null }
                : { type: 'available', version, install: 'app' },
              900,
            ];
          case 'downloading': {
            const percent = (state.percent ?? 0) + 4;
            return percent > 100
              ? [{ type: 'ready', version }, 300]
              : [{ type: 'downloading', version, percent }, state.percent === null ? 800 : 90];
          }
          case 'restarting':
            return [{ type: 'idle', checkedAt: STORY_NOW }, 1500];
          default:
            return null;
        }
      };
      const step = next();
      if (!step) return;
      const timer = setTimeout(() => {
        if (state.type === 'restarting') setCurrent(state.version);
        setState(step[0]);
      }, step[1]);
      return () => clearTimeout(timer);
    }, [state, automatic, current]);

    return (
      <SettingsSection title="Updates">
        <SettingsGroup>
          <UpdateRow
            currentVersion={current}
            state={state}
            onCheck={() => setState({ type: 'checking' })}
            onDownload={() => setState({ type: 'downloading', version, percent: null })}
            onRestart={() => setState({ type: 'restarting', version })}
          />
          <SettingsRow
            label="Update automatically"
            description="Look for new versions, download them and install them when you quit."
            control={
              <Switch
                aria-label="Update automatically"
                checked={automatic}
                onCheckedChange={setAutomatic}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    );
  },
};
