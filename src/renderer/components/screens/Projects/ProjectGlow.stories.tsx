import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Ellipsis, FileText, Folder, LayoutGrid, CircleCheck, Star } from 'lucide-react';
import { TaskPriority, TaskStatus } from '@common/types';
import type { TaskId } from '@common/ids';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Progress } from '../../ui/Progress';
import { Tabs, TabsList, TabsTab } from '../../ui/Tabs';
import { ProjectHeader } from '../../projects/ProjectHeader';
import { AUTH_OVERHAUL } from '../../projects/ProjectCard/fixtures';
import { TaskRow, type TaskRowData } from '../../lists/TaskRow';
import { sampleLinear, sampleTask } from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import { ScreenFrame } from '../Shell/AppFrame';
import styles from './ProjectGlow.module.css';

const SWATCHES = ['red', 'amber', 'green', 'blue', 'indigo', 'pink'] as const;
type Swatch = (typeof SWATCHES)[number];

const TASKS: TaskRowData[] = [
  sampleTask({
    id: 'tsk_pkce' as TaskId,
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-124'),
    subtaskProgress: { completed: 3, total: 4 },
  }),
  sampleTask({
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(2),
    external: sampleLinear('ENG-131'),
  }),
  sampleTask({
    id: 'tsk_audit' as TaskId,
    title: 'Audit token storage',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(3),
  }),
  sampleTask({
    id: 'tsk_guide' as TaskId,
    title: 'Write PKCE migration guide',
    priority: TaskPriority.LOW,
    dueDate: storyDay(5),
  }),
  sampleTask({
    id: 'tsk_tests' as TaskId,
    title: 'Add PKCE end-to-end tests',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(6),
  }),
];

const NOTES = [
  ['PKCE design notes', '25m ago'],
  ['Architecture ADR #4 — PKCE', 'Yesterday'],
  ['Auth provider eval matrix', 'Jun 18'],
] as const;

function ProjectScreen({
  color,
  glow,
  reach = 'top',
}: {
  color: Swatch;
  glow: boolean;
  /** how far down the light goes: the top half of the page, or all the way to its foot */
  reach?: 'top' | 'full';
}) {
  const tint = { '--tint': `var(--swatch-${color})` } as CSSProperties;
  return (
    <ScreenFrame
      page="Projects"
      title="Auth Overhaul"
      actions={
        <>
          <IconButton size="sm" tone="muted" icon={Star} label="Add to favorites" />
          <IconButton size="sm" tone="muted" icon={Ellipsis} label="Project menu" />
        </>
      }
    >
      <div
        className={glow ? styles.glow : undefined}
        data-reach={reach}
        style={{ ...tint, display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}
      >
        <div className={styles.tabsBar}>
          <Tabs variant="ghost" value="overview">
            <TabsList aria-label="Project">
              <TabsTab value="overview" icon={LayoutGrid}>
                Overview
              </TabsTab>
              <TabsTab value="tasks" icon={CircleCheck}>
                Tasks
              </TabsTab>
              <TabsTab value="notes" icon={FileText}>
                Notes
              </TabsTab>
            </TabsList>
          </Tabs>
        </div>
        <div className={styles.overview}>
          <div className={styles.layout}>
            <div className={styles.main}>
              <ProjectHeader
                project={AUTH_OVERHAUL.project}
                icon={
                  <span className={styles.tile}>
                    <Icon icon={Folder} size={20} />
                  </span>
                }
                meta="9 days left"
                description={
                  <p>
                    Move every first-party client to the code flow with PKCE, and retire the
                    implicit grant by Jul 1.
                  </p>
                }
              />
              <section>
                <h2 className={styles.sectionTitle}>Open tasks</h2>
                {TASKS.map((task) => (
                  <TaskRow key={task.id} task={task} compact />
                ))}
              </section>
            </div>
            <aside className={styles.rail}>
              <Card className={styles.railCard}>
                <h2 className={styles.railTitle}>Progress</h2>
                <div className={styles.figure}>
                  <span className={styles.percent}>25%</span>3 of 12 tasks done
                </div>
                <Progress value={25} aria-label="3 of 12 tasks done" />
              </Card>
              <Card className={styles.railCard}>
                <h2 className={styles.railTitle}>Notes</h2>
                {NOTES.map(([title, when]) => (
                  <div key={title} className={styles.note}>
                    <span>{title}</span>
                    <span>{when}</span>
                  </div>
                ))}
              </Card>
            </aside>
          </div>
        </div>
      </div>
    </ScreenFrame>
  );
}

/**
 * An exploration, not a designed screen: a project's Overview with a soft light in the project's
 * colour behind its header. Nothing here is in the app or in Figma, and the page under the light
 * is a stand-in for the app's, built from the same components.
 */
const meta = {
  title: 'Screens/Projects/Project glow',
  parameters: { layout: 'fullscreen' },
  component: ProjectScreen,
  args: { color: 'blue', glow: true, reach: 'top' },
  argTypes: {
    color: { control: 'select', options: SWATCHES },
    reach: { control: 'inline-radio', options: ['top', 'full'] },
  },
} satisfies Meta<typeof ProjectScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The project's colour behind its header. Pick another **color** in Controls, or turn **glow** off. */
export const Glow: Story = {};

/** An amber project. */
export const Amber: Story = {
  args: { color: 'amber' },
};

/** A pink project. */
export const Pink: Story = {
  args: { color: 'pink' },
};

/** The light fading all the way down to the page's foot. */
export const FullHeight: Story = {
  args: { reach: 'full' },
};

/** The full-height light in the light theme. */
export const FullHeightLight: Story = {
  globals: { theme: 'light' },
  args: { reach: 'full' },
};

/** The page as it is today, to compare. */
export const Without: Story = {
  args: { glow: false },
};

/** In the light theme, where the light is drawn at twice the strength. */
export const Light: Story = {
  globals: { theme: 'light' },
};
