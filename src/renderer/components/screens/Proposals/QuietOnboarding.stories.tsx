/**
 * A proposal, not the design system: onboarding in the "Quiet" direction, built from the real
 * components inside the new `AppShell` (the canvas, the lifted panel, one centred column). It uses
 * two patterns the rest of the app already has:
 *
 * - **Setup rows** (Home's Get started, `SetupRow`): on a first run, what can be done is a card of
 *   two rows, each a tile, a line on what it does and one button, not two buttons alone under the
 *   title. With workspaces, the recent ones are the card (`WorkspaceList`), and the two buttons sit
 *   under it, Create workspace the window's one primary.
 * - **The dialog** (`Dialog`): Create workspace is a dialog's surface in place on the panel, with
 *   a dialog's header, its fields, then Back and Create workspace at the end of the last row, with
 *   no footer band.
 *
 * Compare with Screens/Onboarding, which shows the pages today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Add, ArrowLeft, Folder, Help, OpenFolder } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Input } from '../../ui/Input';
import { Logomark } from '../../ui/Logomark';
import { SwatchPicker } from '../../ui/SwatchPicker';
import { WorkspaceTile } from '../../entities/WorkspaceTile';
import { SetupRow } from '../../home/SetupRow';
import { WorkspaceList, WorkspaceListItem } from '../../onboarding/WorkspaceListItem';
import { AppShell } from '../../shell/AppShell';
import type { Swatch } from '../../types';
import styles from './QuietOnboarding.module.css';

const meta = {
  title: 'Proposals/Quiet/Onboarding',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Window({
  width = 1440,
  height = 1024,
  children,
}: {
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return <div style={{ width, height }}>{children}</div>;
}

const HELP = (
  <Button variant="ghost" size="sm" icon={Help} disabled>
    What’s a workspace?
  </Button>
);

interface Workspace {
  name: string;
  color: Swatch;
  detail: string;
  meta: string;
}

const WORKSPACES: Workspace[] = [
  {
    name: 'SurveyMonkey',
    color: 'green',
    detail: 'Last opened 2 days ago',
    meta: 'Created Mar 2026',
  },
  { name: 'Personal', color: 'blue', detail: 'Last opened Oct 24', meta: 'Created Jan 2026' },
  { name: 'Side projects', color: 'indigo', detail: 'Last opened Jun 2', meta: 'Created Apr 2025' },
];

const ALL_WORKSPACES: Workspace[] = [
  ...WORKSPACES,
  { name: 'Open source', color: 'amber', detail: 'Never opened', meta: 'Created Feb 2025' },
  { name: 'Job search', color: 'red', detail: 'Last opened Jan 12', meta: 'Created Dec 2024' },
];

/** Welcome with workspaces: the recent ones as a card, then Create workspace and Open folder. */
function Welcome({ width, height }: { width?: number; height?: number }) {
  return (
    <Window width={width} height={height}>
      <AppShell
        logo={<Logomark size="md" />}
        title="Welcome to DevBrain"
        description="Pick up where you left off, or start a new workspace."
        footer={HELP}
      >
        <WorkspaceList label="Recent workspaces" style={{ width: '100%' }}>
          {WORKSPACES.map((workspace, index) => (
            <WorkspaceListItem
              key={workspace.name}
              {...workspace}
              data-highlighted={index === 0 ? '' : undefined}
            />
          ))}
          <Button variant="link" size="sm" className={styles.more}>
            All workspaces
          </Button>
        </WorkspaceList>
        <div className={styles.actions}>
          <Button variant="primary" icon={Add}>
            Create workspace
          </Button>
          <Button icon={Folder}>Open existing folder…</Button>
        </div>
      </AppShell>
    </Window>
  );
}

/** The first run: no workspaces yet, so the two ways in are setup rows on a card. */
function FirstRun() {
  return (
    <Window>
      <AppShell
        logo={<Logomark size="md" />}
        title="Welcome to DevBrain"
        description="Create a workspace for your tasks, notes and calendar, or open one from a folder."
        footer={HELP}
      >
        <div className={styles.card} role="group" aria-label="Get started">
          <div className={styles.label}>Get started</div>
          <SetupRow
            icon={Add}
            title="Create a workspace"
            description="A new folder for your tasks and notes."
            action={
              <Button size="sm" variant="primary">
                Create
              </Button>
            }
          />
          <SetupRow
            icon={OpenFolder}
            title="Open a workspace"
            description="One you already have, from its folder."
            action={<Button size="sm">Open…</Button>}
          />
        </div>
      </AppShell>
    </Window>
  );
}

/** Choose workspace: every workspace, a page at a time, then Back. */
function ChooseWorkspace() {
  return (
    <Window>
      <AppShell
        logo={<Logomark size="md" />}
        title="Choose a workspace"
        description="Every workspace in your DevBrain folder."
      >
        <WorkspaceList label="Workspaces" style={{ width: '100%' }}>
          {ALL_WORKSPACES.map((workspace) => (
            <WorkspaceListItem key={workspace.name} {...workspace} />
          ))}
          <Button variant="link" size="sm" className={styles.more}>
            Show more
          </Button>
        </WorkspaceList>
        <div className={styles.actions}>
          <Button variant="ghost" icon={ArrowLeft}>
            Back
          </Button>
        </div>
      </AppShell>
    </Window>
  );
}

/** Create workspace: a dialog's surface on the panel, its tile following the name and colour. */
function CreateWorkspace({ name = 'SurveyMonkey', error }: { name?: string; error?: string }) {
  return (
    <Window>
      <AppShell>
        <form className={styles.dialog} aria-label="Create workspace" noValidate>
          <div className={styles.intro}>
            <WorkspaceTile letter={name || 'W'} color="green" size={40} />
            <div className={styles.heading}>
              <h1 className={styles.title}>Create a workspace</h1>
              <p className={styles.description}>
                A workspace is a folder with its own tasks, notes and connected accounts.
              </p>
            </div>
          </div>
          <Field label="Workspace name" error={error}>
            <Input defaultValue={name} placeholder="Personal" />
          </Field>
          <Field label="Colour">
            <SwatchPicker defaultValue="green" aria-label="Colour" />
          </Field>
          <div className={styles.footer}>
            <Button type="button" icon={ArrowLeft}>
              Back
            </Button>
            <Button type="submit" variant="primary" keys="↵">
              Create workspace
            </Button>
          </div>
        </form>
      </AppShell>
    </Window>
  );
}

/** Welcome, with three workspaces: the first is pointed at. */
export const Default: Story = {
  name: 'Welcome (dark)',
  render: () => <Welcome />,
  globals: { theme: 'dark' },
};

export const Light: Story = {
  name: 'Welcome (light)',
  render: () => <Welcome />,
  globals: { theme: 'light' },
};

/** No workspace yet: the two ways in as setup rows, Create the window's one primary. */
export const First: Story = {
  name: 'Welcome, first run',
  render: () => <FirstRun />,
  globals: { theme: 'dark' },
};

export const FirstLight: Story = {
  name: 'Welcome, first run (light)',
  render: () => <FirstRun />,
  globals: { theme: 'light' },
};

/** All workspaces, when Welcome's card shows only the recent ones. */
export const Choose: Story = {
  name: 'Choose a workspace',
  render: () => <ChooseWorkspace />,
  globals: { theme: 'dark' },
};

/** Create workspace, as a dialog on the panel. */
export const Create: Story = {
  name: 'Create workspace (dark)',
  render: () => <CreateWorkspace />,
  globals: { theme: 'dark' },
};

export const CreateLight: Story = {
  name: 'Create workspace (light)',
  render: () => <CreateWorkspace />,
  globals: { theme: 'light' },
};

/** Create pressed without a name: the field says what's missing. */
export const CreateNoName: Story = {
  name: 'Create workspace, no name',
  render: () => <CreateWorkspace name="" error="Enter a name for the workspace." />,
  globals: { theme: 'dark' },
};

/** The compact window, 960 × 640: the column keeps its width and the panel scrolls. */
export const Compact: Story = {
  name: 'Welcome, a compact window',
  render: () => <Welcome width={960} height={640} />,
  globals: { theme: 'dark' },
};
