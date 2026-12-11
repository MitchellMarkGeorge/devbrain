import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowLeft, Help } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Logomark } from '../../ui/Logomark';
import { AppShell } from './AppShell';
import { WindowFrameProvider } from '../../lib/platform';

const meta = {
  title: 'Shell/AppShell',
  component: AppShell,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div style={{ height: 720 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AppShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Figma "Welcome (no workspace)". */
export const NoWorkspace: Story = {
  args: {
    logo: <Logomark size="md" />,
    title: 'Welcome to DevBrain',
    description: 'Your tasks, notes and calendar in one place, stored on this Mac.',
    footer: (
      <Button variant="ghost" size="sm" icon={Help}>
        What’s a workspace?
      </Button>
    ),
    children: (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 360 }}>
        <Button variant="primary" size="lg">
          Create workspace
        </Button>
        <Button variant="ghost" size="lg">
          Open existing folder…
        </Button>
      </div>
    ),
  },
};

/**
 * Onboarding's window, `plain`: no panel, the whole window in the page's colour, so the column
 * stands on its own.
 */
export const Plain: Story = {
  args: { ...NoWorkspace.args, surface: 'plain' },
};
export const PlainDark: Story = {
  name: 'Plain (dark)',
  args: Plain.args,
  globals: { theme: 'dark' },
};

/** A page with a way back (Choose a workspace, Create workspace): Back, with Esc, in the corner. */
export const WithBack: Story = {
  name: 'With a way back',
  args: {
    ...NoWorkspace.args,
    surface: 'plain',
    footer: undefined,
    back: (
      <Button variant="ghost" size="sm" icon={ArrowLeft} keys="Esc">
        Back
      </Button>
    ),
  },
};

/** The same in dark: the content on a panel lifted off the black canvas, as inside a workspace. */
export const NoWorkspaceDark: Story = {
  name: 'No workspace (dark)',
  args: NoWorkspace.args,
  globals: { theme: 'dark' },
};

/** Figma "Splash": the pulsing mark alone. */
export const Splash: Story = {
  args: { logo: <Logomark size="lg" pulse /> },
};

/** Windows: the menu button at the left of the strip, Windows' caption buttons (painted) at its right. */
export const Windows: Story = {
  args: NoWorkspace.args,
  decorators: [
    (Story) => (
      <WindowFrameProvider value={{ platform: 'windows', controls: 'drawn' }}>
        <Story />
      </WindowFrameProvider>
    ),
  ],
};

/** Linux: no strip, as the system frame's title bar is above the page. */
export const Linux: Story = {
  args: NoWorkspace.args,
  decorators: [
    (Story) => (
      <WindowFrameProvider value={{ platform: 'linux', controls: 'drawn' }}>
        <Story />
      </WindowFrameProvider>
    ),
  ],
};
