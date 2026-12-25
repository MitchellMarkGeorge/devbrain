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

/** Following the system: the Light window on the left, the Dark one on the right. */
export const System: Story = { args: { defaultValue: 'system' }, globals: { theme: 'dark' } };

/** As it sits in every workspace's General: the Theme row, stacked, its control under its text. */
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
 * Reduced motion (the `motion: reduce` toolbar global, as `prefers-reduced-motion`). Pointing at a window
 * and choosing one change at once, to the same end state.
 */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  globals: { theme: 'dark', motion: 'reduce' },
};
