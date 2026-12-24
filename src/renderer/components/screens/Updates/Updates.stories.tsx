import { useEffect, useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heading } from '../../layout/Heading';
import { Text } from '../../layout/Text';
import { storyAgo } from '../../lib/story-dates';
import { SettingsGroup, SettingsRow, SettingsSection } from '../../settings/SettingsGroup';
import { UpdateRow, type UpdateState } from '../../settings/UpdateRow';
import { PageContent } from '../../shell/Page';
import { SidebarAction, SidebarUpdate } from '../../shell/Sidebar';
import { Download } from '../../ui/icons';
import { Switch } from '../../ui/Switch';
import { toast, toastManager, ToastProvider } from '../../ui/Toast';
import { TasksPage } from '../Menus/TasksPage';
import { DemoSettingsSidebar, ScreenFrame } from '../Shell/AppFrame';

/*
 * Updating DevBrain, as docs/updates.md proposes it. Nothing here is in the app yet: the note says
 * what main needs first. The chosen pieces are the sidebar's card once a version is ready and
 * Settings' row; the "Alternative" stories are the other places considered for the prompt.
 */
const meta = {
  title: 'Screens/Updates',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};

function ReadyCard({ restarting }: { restarting?: boolean }) {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <SidebarUpdate
      version="1.3.0"
      restarting={restarting}
      onOpen={noop}
      onRestart={noop}
      onDismiss={() => setShown(false)}
    />
  );
}

/**
 * A version has downloaded, and the sidebar's card offers the restart. Nothing showed
 * before this, while it was checking or downloading.
 */
export const Ready: Story = {
  name: 'Ready to install',
  render: () => <TasksPage sidebarCard={<ReadyCard />} />,
};

export const ReadyDark: Story = {
  name: 'Ready to install (dark)',
  render: () => <TasksPage sidebarCard={<ReadyCard />} />,
  globals: { theme: 'dark' },
};

/** Restart pressed: the workspace closes first, waiting for a sync to stop, so this can show for a moment. */
export const Restarting: Story = {
  render: () => <TasksPage sidebarCard={<ReadyCard restarting />} />,
};

function UpdatesSettings({ state }: { state: UpdateState }) {
  // where DevBrain can't install a version itself, all it does automatically is look
  const byHand = state.type === 'available' && state.install === 'browser';
  const automatic = byHand ? 'Check automatically' : 'Update automatically';
  return (
    <ScreenFrame
      sidebar={<DemoSettingsSidebar active="Preferences" />}
      title="Settings · Preferences"
      height={640}
    >
      <PageContent layout="settings">
        <Heading level={1} variant="document">
          Preferences
        </Heading>
        <Text size="sm" tone="muted" style={{ marginTop: 6 }}>
          How DevBrain looks, opens and asks before it acts, in every workspace.
        </Text>
        <div style={{ marginTop: 32 }}>
          <SettingsSection title="Updates">
            <SettingsGroup>
              <UpdateRow currentVersion="1.2.0" state={state} />
              <SettingsRow
                label={automatic}
                description={
                  byHand
                    ? 'Look for new versions, and say when there is one.'
                    : 'Look for new versions, download them and install them when you quit.'
                }
                control={<Switch defaultChecked aria-label={automatic} />}
              />
            </SettingsGroup>
          </SettingsSection>
        </div>
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * Settings › Preferences' Updates group, last on the page (its other groups are left out here): up
 * to date. The menu's Check for Updates… opens this and checks.
 */
export const SettingsUpToDate: Story = {
  name: 'Settings, up to date',
  render: () => <UpdatesSettings state={{ type: 'idle', checkedAt: storyAgo(120) }} />,
};

export const SettingsReady: Story = {
  name: 'Settings, ready to install',
  render: () => <UpdatesSettings state={{ type: 'ready', version: '1.3.0' }} />,
  globals: { theme: 'dark' },
};

/**
 * An install that can't update itself (an AppImage in a folder it can't write to): DevBrain only
 * says there is a new version, and the download page has it.
 */
export const SettingsGetTheUpdate: Story = {
  name: 'Settings, get it from the website',
  render: () => (
    <UpdatesSettings state={{ type: 'available', version: '1.3.0', install: 'browser' }} />
  ),
};

function UpdateToast({ children }: { children: ReactNode }) {
  useEffect(() => {
    let id: string | undefined;
    // once the provider listens
    const timer = setTimeout(() => {
      id = toast({
        title: 'Update ready',
        description: 'Version 1.3.0',
        action: { label: 'Restart', onClick: noop },
        timeout: 0,
      });
    });
    return () => {
      clearTimeout(timer);
      if (id) toastManager.close(id);
    };
  }, []);
  return children;
}

/**
 * Decided against: a toast. It covers the page's corner until it is dealt with, and the toast rules
 * say a state that lasts isn't one.
 */
export const AlternativeToast: Story = {
  name: 'Alternative: a toast',
  render: () => (
    <ToastProvider>
      <UpdateToast>
        <TasksPage />
      </UpdateToast>
    </ToastProvider>
  ),
};

/**
 * Decided against: quieter than the card, one more icon in the footer's row. Easy to miss, which matters on macOS,
 * where DevBrain can run for weeks; and it takes room from the sync line.
 */
export const AlternativeFooterIcon: Story = {
  name: 'Alternative: an icon in the footer',
  render: () => (
    <TasksPage
      sidebarAction={
        <SidebarAction icon={Download} label="Restart to update to 1.3.0" tooltipSide="top" />
      }
    />
  ),
};
