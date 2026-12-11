/**
 * A proposal, not the design system: onboarding in the "Quiet" direction, built from the real
 * components inside the new `AppShell` (the canvas, the lifted panel, one centred column).
 *
 * After Linear's onboarding and the quieter tools' (Typeform, Superhuman Docs, Elicit): each
 * screen says one thing and offers one way on.
 *
 * - **One narrow column, no cards:** the mark, the title and a line, then what to do. Recent
 *   workspaces are plain rows under a quiet label, not a card.
 * - **One wide primary** the column's width (Create workspace), and the second way under it as a
 *   ghost (Open existing folder…). Create workspace submits with ↵.
 * - **The way back in the corner** (Back, Esc), as Linear's and Typeform's are, not beside the
 *   primary.
 * - **Create workspace is one form, bare in the column:** its tile (following the name and colour)
 *   over the title, the name, the colour, then Create workspace (↵).
 *
 * Compare with Screens/Onboarding, which shows the pages today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowLeft, Help } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Input } from '../../ui/Input';
import { Logomark } from '../../ui/Logomark';
import { SwatchPicker } from '../../ui/SwatchPicker';
import { WorkspaceTile } from '../../entities/WorkspaceTile';
import { WorkspaceListItem } from '../../onboarding/WorkspaceListItem';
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
  return (
    <div className={styles.window} style={{ width, height }}>
      {children}
    </div>
  );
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
  { name: 'SurveyMonkey', color: 'green', detail: 'Last opened 2 days ago', meta: 'Mar 2026' },
  { name: 'Personal', color: 'blue', detail: 'Last opened Oct 24', meta: 'Jan 2026' },
  { name: 'Side projects', color: 'indigo', detail: 'Last opened Jun 2', meta: 'Apr 2025' },
];

const ALL_WORKSPACES: Workspace[] = [
  ...WORKSPACES,
  { name: 'Open source', color: 'amber', detail: 'Never opened', meta: 'Feb 2025' },
  { name: 'Job search', color: 'red', detail: 'Last opened Jan 12', meta: 'Dec 2024' },
];

/** The two ways in: Create workspace, the one primary, then Open existing folder… under it. */
function WaysIn() {
  return (
    <div className={styles.stack}>
      <Button variant="primary" size="lg" className={styles.wide}>
        Create workspace
      </Button>
      <Button variant="ghost" size="lg" className={styles.wide}>
        Open existing folder…
      </Button>
    </div>
  );
}

/** Workspaces as plain rows under a quiet label, the first pointed at. */
function Rows({
  label,
  aside,
  workspaces,
  more,
}: {
  label: string;
  aside?: string;
  workspaces: Workspace[];
  more?: string;
}) {
  return (
    <div className={styles.list} role="group" aria-label={label}>
      <div className={styles.label}>
        <span>{label}</span>
        {aside && <span>{aside}</span>}
      </div>
      {workspaces.map((workspace, index) => (
        <WorkspaceListItem
          key={workspace.name}
          {...workspace}
          data-highlighted={index === 0 ? '' : undefined}
        />
      ))}
      {more && (
        <Button variant="ghost" size="sm" style={{ alignSelf: 'flex-start' }}>
          {more}
        </Button>
      )}
    </div>
  );
}

/** Welcome with workspaces: the recent ones as rows, a hairline, then the two ways in. */
function Welcome({ width, height }: { width?: number; height?: number }) {
  return (
    <Window width={width} height={height}>
      <AppShell
        surface="plain"
        logo={<Logomark size="md" />}
        title="Welcome back"
        description="Pick up where you left off, or start a new workspace."
        footer={HELP}
      >
        <div className={styles.stack}>
          <Rows
            label="Recent workspaces"
            aside="Created"
            workspaces={WORKSPACES}
            more="All workspaces"
          />
          <div className={styles.divider} />
          <WaysIn />
        </div>
      </AppShell>
    </Window>
  );
}

/** The first run: the mark, the title, one line, and the two ways in. Nothing else. */
function FirstRun() {
  return (
    <Window>
      <AppShell
        surface="plain"
        logo={<Logomark size="md" />}
        title="Welcome to DevBrain"
        description="Start a workspace for your tasks, notes and calendar, or open one you have."
        footer={HELP}
      >
        <WaysIn />
      </AppShell>
    </Window>
  );
}

/** Choose workspace: every workspace as rows, Show more, and the way back in the corner. */
function ChooseWorkspace() {
  return (
    <Window>
      <AppShell
        surface="plain"
        logo={<Logomark size="md" />}
        title="Choose a workspace"
        description="Every workspace in your DevBrain folder."
      >
        <div className={styles.stack}>
          <Rows label="Workspaces" aside="Created" workspaces={ALL_WORKSPACES} more="Show more" />
        </div>
      </AppShell>
      <Button variant="ghost" size="sm" icon={ArrowLeft} keys="Esc" className={styles.back}>
        Back
      </Button>
    </Window>
  );
}

/** Create workspace: the tile over the title, the name and colour bare, one wide primary. */
function CreateWorkspace({ name = 'SurveyMonkey', error }: { name?: string; error?: string }) {
  return (
    <Window>
      <AppShell
        surface="plain"
        logo={<WorkspaceTile letter={name || 'W'} color="green" size={48} />}
        title="Create a workspace"
        description="A folder with its own tasks, notes and connected accounts."
      >
        <form className={styles.stack} aria-label="Create workspace" noValidate>
          <div className={styles.fields}>
            <Field label="Name" error={error}>
              <Input defaultValue={name} placeholder="Personal" />
            </Field>
            <Field label="Colour">
              <SwatchPicker defaultValue="green" aria-label="Colour" />
            </Field>
          </div>
          <Button type="submit" variant="primary" size="lg" keys="↵" className={styles.wide}>
            Create workspace
          </Button>
        </form>
      </AppShell>
      <Button variant="ghost" size="sm" icon={ArrowLeft} keys="Esc" className={styles.back}>
        Back
      </Button>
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

/** No workspace yet: one line, Create workspace, and Open existing folder… under it. */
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

/** All workspaces, when Welcome shows only the recent ones. */
export const Choose: Story = {
  name: 'Choose a workspace',
  render: () => <ChooseWorkspace />,
  globals: { theme: 'dark' },
};

/** Create workspace: one form, bare in the column. */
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
