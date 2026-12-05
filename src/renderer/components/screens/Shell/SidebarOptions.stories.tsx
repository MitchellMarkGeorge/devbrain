import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskRow } from '../../lists/TaskRow';
import { PageContent } from '../../shell/Page';
import { TooltipProvider } from '../../ui/Tooltip';
import { DemoSidebar, ScreenFrame } from './AppFrame';
import { FIGMA_TASKS, TasksToolbar } from './fixtures';
import { SidebarOptionA, SidebarOptionB, SidebarOptionC } from './SidebarOptions';
import styles from './SidebarOptions.module.css';

/**
 * Three mock-ups of a redesigned sidebar, to choose between; none is in the app. They share
 * tighter rows, counts and hover actions, and differ in what the sidebar holds under its pages.
 */
const meta = {
  title: 'Screens/Shell/Sidebar options',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Column({
  name,
  children,
  sidebar,
}: {
  name: string;
  children: string;
  sidebar: ReactNode;
}) {
  return (
    <div className={styles.column}>
      <p className={styles.caption}>
        <strong>{name}</strong>
        <span className={styles.captionText}>{children}</span>
      </p>
      <div className={styles.frame}>{sidebar}</div>
    </div>
  );
}

/** Today's sidebar and the three options, side by side. Point at rows and labels for their actions. */
export const Compare: Story = {
  render: () => (
    <TooltipProvider>
      <div className={styles.compare}>
        <Column name="Today" sidebar={<DemoSidebar active="Tasks" sync="synced" />}>
          32px rows, every one the same weight. Pages, Recents, Favorites.
        </Column>
        <Column name="A · Tighter" sidebar={<SidebarOptionA active="Tasks" />}>
          28px rows, pages lead and carry counts, Favorites before Recents, actions on hover.
        </Column>
        <Column name="B · Projects" sidebar={<SidebarOptionB active="Tasks" />}>
          A, with the projects listed: each opens to its tasks and notes and shows its progress.
        </Column>
        <Column name="C · Today" sidebar={<SidebarOptionC active="Tasks" />}>
          A, with the day in place of Recents: meetings left today, then tasks in progress.
        </Column>
      </div>
    </TooltipProvider>
  ),
};

function TasksPage() {
  return (
    <>
      <TasksToolbar />
      <PageContent layout="list">
        {FIGMA_TASKS.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </PageContent>
    </>
  );
}

/** A in the window: today's blocks, tighter, with counts and Favorites first. */
export const OptionATighter: Story = {
  name: 'A · Tighter',
  render: () => (
    <ScreenFrame title="Tasks" sidebar={<SidebarOptionA active="Tasks" />}>
      <TasksPage />
    </ScreenFrame>
  ),
};

/** B in the window, on a project's tasks: the project's row is open and its Tasks current. */
export const OptionBProjects: Story = {
  name: 'B · Projects',
  render: () => (
    <ScreenFrame title="Auth Overhaul" sidebar={<SidebarOptionB active="Auth Overhaul/Tasks" />}>
      <TasksPage />
    </ScreenFrame>
  ),
};

/** C in the window: the day's meetings and the tasks in progress, under the pages. */
export const OptionCToday: Story = {
  name: 'C · Today',
  render: () => (
    <ScreenFrame title="Tasks" sidebar={<SidebarOptionC active="Tasks" />}>
      <TasksPage />
    </ScreenFrame>
  ),
};
