/**
 * A proposal, not the design system: ways to show a task that is in the trash, opened from Trash
 * (or a link). Today it is an amber notice over the page ("This task is in the trash. Restore it to
 * change it.") with Restore, the page read-only and its star and "…" gone. The same task in each:
 *
 * - **A. A quiet bar**: the notice, neutral (the trash isn't a warning: colour means state), saying
 *   when it was trashed, with Restore and Delete forever.
 * - **B. In the title bar**: no bar; the page's actions become "In the trash", Restore and Delete
 *   forever, where its star and "…" were; the page a step back.
 * - **C. A floating bar**: the selection bar's place and shape at the foot, the page a step back.
 * - **D. Restore when you try**: nothing over the page but the title bar's state; trying to change
 *   something asks to restore it first (as Apple Notes' Recently Deleted does).
 *
 * Built instead: **E**, a status line under the title ("Trashed 3m ago", in grey on a band, the can in red) with Delete
 * forever and Restore in the title bar (`shared/components/Trashed.tsx`), the page at full
 * strength. "Today" below is the amber notice it replaced.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { Calendar, Delete, Restore, Trash } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { EditorTitle } from '../../editor/EditorContent';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { PropertyField, PropertyGroup, PropertyList } from '../../detail/PropertyRow';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';
import styles from './TrashedTask.module.css';

const meta = {
  title: 'Proposals/Quiet/Trashed task',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const TITLE = 'Rate limit by key, not by IP';

function Rail() {
  return (
    <aside className={styles.rail} aria-label="Task details">
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">
            <EntityPill
              interactive
              glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}
            >
              Not started
            </EntityPill>
          </PropertyField>
          <PropertyField label="Priority">
            <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              High
            </EntityPill>
          </PropertyField>
          <PropertyField label="Due">
            <EntityPill interactive glyph={Calendar}>
              Dec 17
            </EntityPill>
          </PropertyField>
          <PropertyField label="Project">
            <EntityPill
              interactive
              entity={{ type: 'project', title: 'Public API', color: 'green' }}
            />
          </PropertyField>
        </PropertyList>
      </PropertyGroup>
    </aside>
  );
}

function Content({ titleExtra }: { titleExtra?: ReactNode }) {
  return (
    <div className={styles.column}>
      <div className={styles.anchor}>
        <EditorTitle size="page">{TITLE}</EditorTitle>
        {titleExtra}
      </div>
      <p className={styles.text}>
        Limit requests by API key instead of by client IP, so one office behind a NAT doesn’t share
        a single budget. Keep the IP limit as a floor for unauthenticated calls.
      </p>
    </div>
  );
}

function TaskPage({
  actions = <DemoDetailActions />,
  over,
  under,
  faded = false,
  titleExtra,
}: {
  actions?: ReactNode;
  /** drawn over the content and the rail */
  over?: ReactNode;
  /** drawn over the page, at its foot */
  under?: ReactNode;
  faded?: boolean;
  titleExtra?: ReactNode;
}) {
  return (
    <ScreenFrame page="Tasks" title={TITLE} actions={actions}>
      <div className={styles.page}>
        {over && <div style={{ padding: '48px 24px 0' }}>{over}</div>}
        <div className={styles.layout} style={over ? { paddingTop: 32 } : undefined}>
          <div
            className={faded ? styles.faded : undefined}
            style={{ flex: '1 1 auto', maxWidth: 680, minWidth: 0 }}
          >
            <Content titleExtra={titleExtra} />
          </div>
          <div className={faded ? styles.faded : undefined}>
            <Rail />
          </div>
        </div>
        {under}
      </div>
    </ScreenFrame>
  );
}

/* ---------- today ---------- */

/** Today: the amber notice over the page, Restore only. */
export const Today: Story = {
  render: () => (
    <TaskPage
      actions={null}
      over={
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            maxWidth: 1000,
            margin: '0 auto',
            padding: '8px 8px 8px 12px',
            border: '1px solid color-mix(in oklab, var(--health-at-risk) 40%, transparent)',
            borderRadius: 8,
            background: 'color-mix(in oklab, var(--health-at-risk) 15%, transparent)',
            fontSize: 13,
          }}
        >
          <Icon icon={Trash} size={16} style={{ color: 'var(--health-at-risk)' }} />
          <span style={{ flex: 1 }}>This task is in the trash. Restore it to change it.</span>
          <Button size="sm" icon={Restore}>
            Restore
          </Button>
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/* ---------- A. a quiet bar ---------- */

function QuietBar() {
  return (
    <div className={styles.quietBar} role="status">
      <Icon icon={Trash} size={14} />
      <span>
        <strong>In the trash</strong> since Thursday. Restore it to change it.
      </span>
      <span className={styles.spacer} />
      <Button size="sm" variant="destructive-ghost" icon={Delete}>
        Delete forever
      </Button>
      <Button size="sm" icon={Restore}>
        Restore
      </Button>
    </div>
  );
}

/** A. The notice, neutral: a grey band, when it was trashed, Delete forever beside Restore. */
export const QuietBarDark: Story = {
  name: 'A. Quiet bar',
  render: () => <TaskPage actions={null} over={<QuietBar />} />,
  globals: { theme: 'dark' },
};

export const QuietBarLight: Story = {
  name: 'A. Quiet bar (light)',
  render: () => <TaskPage actions={null} over={<QuietBar />} />,
  globals: { theme: 'light' },
};

/* ---------- B. in the title bar ---------- */

function TitleBarActions() {
  return (
    <div className={styles.titleActions}>
      <span className={styles.stateChip}>
        <Icon icon={Trash} size={12} />
        In the trash
      </span>
      <Button size="sm" variant="destructive-ghost">
        Delete forever
      </Button>
      <Button size="sm" icon={Restore}>
        Restore
      </Button>
    </div>
  );
}

/**
 * B. No bar: the title bar says it is in the trash, and its Restore and Delete forever take the
 * place of the star and "…"; the page a step back.
 */
export const TitleBarDark: Story = {
  name: 'B. In the title bar',
  render: () => <TaskPage actions={<TitleBarActions />} faded />,
  globals: { theme: 'dark' },
};

export const TitleBarLight: Story = {
  name: 'B. In the title bar (light)',
  render: () => <TaskPage actions={<TitleBarActions />} faded />,
  globals: { theme: 'light' },
};

/* ---------- C. a floating bar ---------- */

function FloatingBar() {
  return (
    <div className={styles.floating}>
      <div className={styles.floatingBar} role="status">
        <Icon icon={Trash} size={14} />
        In the trash
        <span className={styles.floatingMeta}>since Thursday</span>
        <Button size="sm" variant="destructive-ghost">
          Delete forever
        </Button>
        <Button size="sm" variant="primary" icon={Restore}>
          Restore
        </Button>
      </div>
    </div>
  );
}

/** C. The selection bar's place at the foot: what it is, and its two actions; the page faded. */
export const FloatingDark: Story = {
  name: 'C. Floating bar',
  render: () => <TaskPage actions={null} faded under={<FloatingBar />} />,
  globals: { theme: 'dark' },
};

export const FloatingLight: Story = {
  name: 'C. Floating bar (light)',
  render: () => <TaskPage actions={null} faded under={<FloatingBar />} />,
  globals: { theme: 'light' },
};

/* ---------- D. restore when you try ---------- */

function Prompt() {
  return (
    <div className={styles.prompt} role="dialog" aria-label="Restore to change it">
      <span className={styles.promptTitle}>Restore this task to change it?</span>
      <span>It’s in the trash. Restoring puts it back where it was, with its subtasks.</span>
      <div className={styles.promptActions}>
        <Button size="sm" variant="ghost">
          Cancel
        </Button>
        <Button size="sm" variant="primary" icon={Restore}>
          Restore
        </Button>
      </div>
    </div>
  );
}

/**
 * D. The title bar's state alone, and nothing over the page; a click on the title (or any value)
 * asks to restore the task first.
 */
export const OnEditDark: Story = {
  name: 'D. Restore when you try',
  render: () => (
    <TaskPage
      actions={
        <div className={styles.titleActions}>
          <span className={styles.stateChip}>
            <Icon icon={Trash} size={12} />
            In the trash
          </span>
        </div>
      }
      titleExtra={<Prompt />}
    />
  ),
  globals: { theme: 'dark' },
};
