import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SettingsGroup, SettingsRow, SettingsSection } from '../SettingsGroup';
import { ThemePicker } from './ThemePicker';

const meta = {
  title: 'Settings/ThemePicker',
  component: ThemePicker,
  args: { defaultValue: 'dark' },
  decorators: [
    (Story) => (
      <div style={{ width: 608 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ThemePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Three small windows, the current one ringed in the accent. */
export const Dark: Story = { globals: { theme: 'dark' } };

export const Light: Story = {
  args: { defaultValue: 'light' },
  globals: { theme: 'light' },
};

/** Following the system: its window split between the two. */
export const System: Story = { args: { defaultValue: 'system' }, globals: { theme: 'dark' } };

/** As it sits in Preferences: the Theme row, stacked, its control under its text. */
export const InSettings: Story = {
  name: 'In a settings row',
  render: (args) => (
    <SettingsSection title="Appearance">
      <SettingsGroup>
        <SettingsRow
          stacked
          label="Theme"
          description="Pick one, or follow your system."
          control={<ThemePicker {...args} />}
        />
      </SettingsGroup>
    </SettingsSection>
  ),
  globals: { theme: 'dark' },
};

/**
 * Reduced motion: the durations at 0ms, as under `prefers-reduced-motion`. Pointing at a window
 * and choosing one change at once, to the same end state.
 */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  decorators: [
    (Story) => (
      <div style={{ '--duration-fast': '0ms', '--duration-normal': '0ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  globals: { theme: 'dark' },
};
