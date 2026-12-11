import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowLeft, Help } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Input } from '../../ui/Input';
import { Logomark } from '../../ui/Logomark';
import { AppShell } from '../../shell/AppShell';
import { SwatchPicker } from '../../ui/SwatchPicker';
import { WorkspaceList, WorkspaceListItem } from '../../onboarding/WorkspaceListItem';
import { WorkspaceTile } from '../../entities/WorkspaceTile';
import { HomeScreen } from '../Home/HomeScreens';

const meta = {
  title: 'Screens/Onboarding/Onboarding',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Window({ children }: { children: ReactNode }) {
  return <div style={{ width: 1440, height: 1024 }}>{children}</div>;
}

// the narrow column the pages draw their content in
const column = { display: 'flex', flexDirection: 'column', gap: 8, width: 360 } as const;

const HELP = (
  <Button variant="ghost" size="sm" icon={Help} disabled>
    What’s a workspace?
  </Button>
);

/**
 * Figma "Welcome (existing workspaces, no paths)" (7285:53770), as Quiet draws it: "Welcome back",
 * the recent workspaces as plain rows, then Create workspace (the one primary, as wide as the
 * column) and Open existing folder… under it.
 */
export const Welcome: Story = {
  render: () => (
    <Window>
      <AppShell
        surface="plain"
        logo={<Logomark size="md" />}
        title="Welcome back"
        description="Pick up where you left off, or start a new workspace."
        footer={HELP}
      >
        <div style={column}>
          <WorkspaceList label="Recent workspaces" aside="Created" variant="plain">
            <WorkspaceListItem
              name="SurveyMonkey"
              color="green"
              detail="Last opened 2 days ago"
              meta="Mar 2026"
              data-highlighted=""
            />
            <WorkspaceListItem
              name="Personal"
              color="blue"
              detail="Last opened Oct 24"
              meta="Jan 2026"
            />
            <WorkspaceListItem
              name="Side projects"
              color="indigo"
              detail="Last opened Jun 2"
              meta="Apr 2025"
            />
          </WorkspaceList>
          <div style={{ height: 1, margin: '16px 0', background: 'var(--border)' }} />
          <Button variant="primary" size="lg">
            Create workspace
          </Button>
          <Button variant="ghost" size="lg">
            Open existing folder…
          </Button>
        </div>
      </AppShell>
    </Window>
  ),
};

/** Figma "Welcome (no workspace)" (7175:19898): the first run, the two ways in alone. */
export const FirstRun: Story = {
  render: () => (
    <Window>
      <AppShell
        surface="plain"
        logo={<Logomark size="md" />}
        title="Welcome to DevBrain"
        description="Start a workspace for your tasks, notes and calendar, or open one you have."
        footer={HELP}
      >
        <div style={column}>
          <Button variant="primary" size="lg">
            Create workspace
          </Button>
          <Button variant="ghost" size="lg">
            Open existing folder…
          </Button>
        </div>
      </AppShell>
    </Window>
  ),
};

/**
 * Figma "Create workspace" (7175:20087), `/workspaces/new`, as Quiet draws it: the tile in place of
 * the mark, one bare form, Create workspace as wide as the column, and Back (Esc) in the corner.
 * The same page from Welcome and from the app's "New workspace…".
 */
export const CreateWorkspace: Story = {
  render: () => (
    <Window>
      <AppShell
        surface="plain"
        logo={<WorkspaceTile letter="S" color="green" size={48} />}
        title="Create a workspace"
        description="A folder with its own tasks, notes and connected accounts."
        back={
          <Button variant="ghost" size="sm" icon={ArrowLeft} keys="Esc">
            Back
          </Button>
        }
      >
        <div style={{ ...column, gap: 16 }}>
          <Field label="Workspace name">
            <Input defaultValue="SurveyMonkey" />
          </Field>
          <Field label="Colour">
            <SwatchPicker defaultValue="green" aria-label="Colour" />
          </Field>
          <Button variant="primary" size="lg" keys="↵" style={{ marginTop: 8 }}>
            Create workspace
          </Button>
        </div>
      </AppShell>
    </Window>
  ),
};

/** Figma "Home (workspace switcher open)" (7263:46122): the sidebar's workspace menu. */
export const WorkspaceSwitcherOpen: Story = {
  render: () => <HomeScreen workspaceMenuOpen />,
};
