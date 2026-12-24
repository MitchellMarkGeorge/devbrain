import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import {
  Calendar,
  CalendarDate,
  Focus,
  Help,
  Home,
  Notes,
  Projects,
  Settings,
  Tasks,
  Trash,
} from '../../ui/icons';
import { DemoSettingsSidebar, DemoWorkspace } from '../../screens/Shell/AppFrame';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncStatus, type SyncState } from '../SyncStatus';
import { Button } from '../../ui/Button';
import { TooltipProvider } from '../../ui/Tooltip';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarHeader,
  SidebarHint,
  SidebarItem,
  SidebarUpdate,
  SidebarUpNext,
} from './Sidebar';

const meta = {
  title: 'Shell/Sidebar',
  component: Sidebar,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <TooltipProvider>
        {/* the canvas's height, so the footer stays in view and the middle scrolls when short */}
        <div style={{ height: '100vh', display: 'flex' }}>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof Sidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

type Page = 'Home' | 'Focus' | 'Tasks' | 'Projects' | 'Notes' | 'Calendar';

const PAGES: { label: Page; icon: typeof Home }[] = [
  { label: 'Home', icon: Home },
  { label: 'Focus', icon: Focus },
  { label: 'Tasks', icon: Tasks },
  { label: 'Projects', icon: Projects },
  { label: 'Notes', icon: Notes },
  { label: 'Calendar', icon: Calendar },
];

const MEETING = { title: 'Daily standup', when: 'in 8m · 9:30 AM', color: 'green' } as const;

interface FullSidebarProps {
  active?: Page;
  /** the tasks in focus, at Focus's end (0 draws nothing) */
  inFocus?: number;
  /** the next meeting's start, at Calendar's end ("2:30 PM"; "" draws nothing) */
  nextAt?: string;
  /** a meeting starting within 15 minutes: the card above the footer */
  meeting?: boolean;
  /** a new version downloaded: its card, when no meeting takes the slot */
  update?: 'ready' | 'restarting';
  /** nothing opened yet: Recents says what it will hold */
  fresh?: boolean;
  sync?: SyncState;
}

/**
 * The whole sidebar as the proposal's second pass draws it (`QuietSidebarNext`), as the app builds
 * it: the workspace (New stays in the title bar), the pages with their figures, Favorites, then Recents, and the footer. The app feeds the
 * figures and the card (`layouts/workspace/SidebarFigures`); here they are props.
 */
function FullSidebar({
  active = 'Tasks',
  inFocus = 3,
  nextAt = '2:30 PM',
  meeting,
  update,
  fresh,
  sync,
}: FullSidebarProps) {
  const [dismissed, setDismissed] = useState(false);
  const meta: Partial<Record<Page, { value: ReactNode; label?: string }>> = {
    Focus: { value: inFocus, label: `${inFocus} tasks in focus` },
    Calendar: { value: meeting ? '9:30 AM' : nextAt },
  };
  return (
    <Sidebar
      header={
        <SidebarHeader>
          <DemoWorkspace />
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup>
          {PAGES.map((page) => (
            <SidebarItem
              key={page.label}
              icon={page.icon}
              active={page.label === active}
              meta={meta[page.label]?.value}
              metaLabel={meta[page.label]?.label}
            >
              {page.label}
            </SidebarItem>
          ))}
        </SidebarGroup>
        <SidebarGroup label="Favorites" add={{ label: 'Add to Favorites', onClick: () => {} }}>
          <SidebarItem icon={Projects} iconColor="amber">
            API Gateway v2
          </SidebarItem>
          <SidebarItem icon={Projects} iconColor="blue">
            Auth Overhaul
          </SidebarItem>
          <SidebarItem icon={CalendarDate} iconColor="green">
            Sprint Planning
          </SidebarItem>
          <SidebarItem icon={Notes}>Auth provider eval matrix</SidebarItem>
        </SidebarGroup>
        <SidebarGroup label="Recents">
          {fresh ? (
            <SidebarHint>What you open shows here.</SidebarHint>
          ) : (
            <>
              <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
                Implement OAuth2 PKCE flow
              </SidebarItem>
              <SidebarItem icon={CalendarDate} iconColor="green">
                Mitchell / Jesse 1:1
              </SidebarItem>
              <SidebarItem icon={Notes}>PKCE design notes</SidebarItem>
              <SidebarItem icon={<StatusIcon status={TaskStatus.NOT_STARTED} />}>
                Audit token storage
              </SidebarItem>
            </>
          )}
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter
        card={
          meeting ? (
            <SidebarUpNext key="meeting" {...MEETING} onOpen={() => {}} onJoin={() => {}} />
          ) : (
            update &&
            !dismissed && (
              <SidebarUpdate
                key="update"
                version="1.3.0"
                restarting={update === 'restarting'}
                onOpen={() => {}}
                onRestart={() => {}}
                onDismiss={() => setDismissed(true)}
              />
            )
          )
        }
      >
        <SidebarFooterActions>
          <SidebarAction icon={Trash} label="Trash" tooltipSide="top" />
          <SidebarAction icon={Settings} label="Settings" shortcut="," tooltipSide="top" />
          <SidebarAction icon={Help} label="Help" shortcut="?" tooltipSide="top" />
        </SidebarFooterActions>
        {sync && <SyncStatus state={sync} retryAt="9:15 AM" onRetry={() => {}} />}
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * The sidebar: the workspace at its top, taking the row (New is in the title bar); the pages, the current
 * one on a chip, Focus and Calendar with a quiet figure at their end; Favorites, then Recents, 20px
 * apart; and the footer's Trash, Settings and Help. Point at a row for the hover a step under the
 * chip, and at Favorites for its chevron and "+". Inside a `WorkspaceShell` it sits under the
 * shell's title bar (traffic lights, toggle, back, forward); see Shell/WorkspaceShell.
 */
export const Default: Story = { render: () => <FullSidebar /> };

export const DefaultDark: Story = {
  name: 'Default (dark)',
  render: () => <FullSidebar />,
  globals: { theme: 'dark' },
};

/** A meeting within 15 minutes: the card rises above the footer with Join, and goes once it starts. */
export const MeetingSoon: Story = {
  name: 'A meeting about to start',
  render: () => <FullSidebar meeting />,
};

export const MeetingSoonDark: Story = {
  name: 'A meeting about to start (dark)',
  render: () => <FullSidebar meeting />,
  globals: { theme: 'dark' },
};

/** A new version is downloaded: Restart installs it now, × puts the card away until the next version. */
export const UpdateReady: Story = {
  name: 'An update ready',
  render: () => <FullSidebar update="ready" />,
};

export const UpdateReadyDark: Story = {
  name: 'An update ready (dark)',
  render: () => <FullSidebar update="ready" />,
  globals: { theme: 'dark' },
};

/** Restart pressed: DevBrain closes its workspace before it quits, which can take a moment. */
export const UpdateRestarting: Story = {
  name: 'An update, restarting',
  render: () => <FullSidebar update="restarting" />,
};

/**
 * A meeting and an update at once: the slot holds one card, and the meeting takes it. The update
 * card shows once the meeting has started; press the button to start it.
 */
export const MeetingOverUpdate: Story = {
  name: 'A meeting before an update',
  render: function MeetingThenUpdate() {
    const [meeting, setMeeting] = useState(true);
    return (
      <>
        <FullSidebar meeting={meeting} update="ready" />
        <div style={{ padding: 24 }}>
          <Button onClick={() => setMeeting((on) => !on)}>
            {meeting ? 'Start the meeting' : 'Bring the meeting back'}
          </Button>
        </div>
      </>
    );
  },
};

/**
 * Nothing in focus and no meetings left: the figures go (zero draws nothing); a new workspace's
 * Recents says what it will hold; the sync line shows, as it needs attention (offline).
 */
export const QuietDay: Story = {
  name: 'A quiet day',
  render: () => <FullSidebar inFocus={0} nextAt="" fresh sync="offline" />,
  globals: { theme: 'dark' },
};

export const QuietDayLight: Story = {
  name: 'A quiet day (light)',
  render: () => <FullSidebar inFocus={0} nextAt="" fresh sync="offline" />,
};

/**
 * Reduced motion (the toolbar's Motion: Reduce): the meeting card is there at once, without rising.
 * The end state is the same.
 */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  render: () => <FullSidebar meeting />,
  globals: { motion: 'reduce' },
};

/**
 * The figures as numbers: a count past 99 reads "99+", and zero draws nothing. Each item keeps its
 * label as its name; `metaLabel` gives a screen reader the figure in words ("120 tasks in focus"),
 * as the item's description.
 */
export const Figures: Story = {
  render: () => (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarItem icon={Focus} meta={3} metaLabel="3 tasks in focus" active>
            Focus
          </SidebarItem>
          <SidebarItem icon={Focus} meta={120} metaLabel="120 tasks in focus">
            Focus, past 99
          </SidebarItem>
          <SidebarItem icon={Focus} meta={0} metaLabel="0 tasks in focus">
            Focus, none
          </SidebarItem>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  ),
};

/** Settings' own sidebar, drawn the same way: Back to app, then Current workspace and All workspaces. */
export const SettingsSidebar: Story = {
  name: 'Settings',
  render: () => <DemoSettingsSidebar active="Preferences" />,
};

export const SettingsSidebarDark: Story = {
  name: 'Settings (dark)',
  render: () => <DemoSettingsSidebar active="Preferences" />,
  globals: { theme: 'dark' },
};

/**
 * The sync line after the footer's actions, while a sync needs attention: syncing, failed
 * (with Retry), rate limited, offline, off, none. Synced draws nothing. Pick one with the `sync`
 * control.
 */
export const WithSyncStatus: StoryObj<{ sync: SyncState }> = {
  args: { sync: 'error' },
  argTypes: {
    sync: {
      control: 'inline-radio',
      options: ['synced', 'syncing', 'error', 'rate-limited', 'offline', 'off', 'none'],
    },
  },
  render: ({ sync }) => <FullSidebar sync={sync} />,
};

/** Favorites and Recents fold away from their labels: point at a label for its chevron, click to fold. */
export const CollapsibleGroups: Story = {
  render: function Groups() {
    const [open, setOpen] = useState(true);
    return (
      <Sidebar>
        <SidebarContent>
          <SidebarGroup label="Recents" open={open} onOpenChange={setOpen}>
            <SidebarItem icon={Projects} iconColor="blue">
              Auth Overhaul
            </SidebarItem>
            <SidebarItem bar="green">Mitchell / Jesse 1:1</SidebarItem>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    );
  },
};

/** An empty group keeps its label and says what it would hold. */
export const EmptyGroupHint: Story = {
  render: () => (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup label="Favorites">
          <SidebarHint>Star a task, note or project to keep it here.</SidebarHint>
        </SidebarGroup>
        <SidebarGroup label="Recents">
          <SidebarHint>What you open shows here.</SidebarHint>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  ),
};

/**
 * The footer's row in every sync state: the actions at its start, the line after them; synced draws
 * no line, and the actions keep their place; the
 * last has no source connected ("Set up sync", quieter). The line shortens before the actions do;
 * Settings is the current page in the last.
 */
export const FooterStates: Story = {
  render: () => {
    const states: SyncState[] = [
      'synced',
      'syncing',
      'error',
      'rate-limited',
      'offline',
      'off',
      'none',
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 256, padding: 12 }}>
        {states.map((state) => (
          <SidebarFooter key={state}>
            <SidebarFooterActions>
              <SidebarAction icon={Trash} label="Trash" tooltipSide="top" />
              <SidebarAction
                icon={Settings}
                label="Settings"
                tooltipSide="top"
                active={state === 'none'}
              />
              <SidebarAction icon={Help} label="Help" shortcut="?" tooltipSide="top" />
            </SidebarFooterActions>
            <SyncStatus state={state} retryAt="9:15 AM" onRetry={() => {}} />
          </SidebarFooter>
        ))}
      </div>
    );
  },
};
