import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Copy, Delete } from '../../ui/icons';
import { Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { Button } from '../../ui/Button';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { usePageSize, useWindowSize, useWorkspaceShell } from './context';
import { DropdownMenuItem, DropdownMenuSeparator } from '../../ui/DropdownMenu';
import { Heading } from '../../layout/Heading';
import { Page, PageContent, PageFavoriteButton, PageMenuButton, PageToolbar } from '../Page';
import { WindowFrameProvider, type Platform } from '../../lib/platform';
import { DemoSidebar, demoTitleBar } from '../../screens/Shell/AppFrame';
import { TaskList } from '../../lists/TaskList';
import { manyTasks } from '../../lists/TaskRow/fixtures';
import { WorkspaceShell, type WorkspaceShellControls } from './WorkspaceShell';
import { defaultKeymap, KeyboardProvider, useCommands } from '@renderer/keyboard';

// the shell with ⌘\ bound as the app binds it: the keymap's sidebar.toggle runs the shell's
// toggle, through its controlsRef
function ShellWithKeys(props: React.ComponentProps<typeof WorkspaceShell>) {
  const controls = useRef<WorkspaceShellControls>(null);
  useCommands([
    {
      id: 'sidebar.toggle',
      title: 'Toggle sidebar',
      scope: 'global',
      run: () => controls.current?.toggleSidebar(),
    },
  ]);
  return <WorkspaceShell controlsRef={controls} {...props} />;
}

const meta = {
  title: 'Shell/WorkspaceShell',
  component: WorkspaceShell,
  parameters: { layout: 'fullscreen' },
  args: { sidebar: null },
} satisfies Meta<typeof WorkspaceShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The sizes the page reads: the window's (`useWindowSize()`) and the page's own
 * (`usePageSize()`), which narrows as the sidebar docks or a sheet docks beside it.
 */
function Sizes() {
  return (
    <Text tone="muted" data-testid="sizes">
      Window: {useWindowSize()} · Page: {usePageSize()}
    </Text>
  );
}

function Frame({
  width,
  height,
  ...props
}: { width: number; height: number } & Partial<React.ComponentProps<typeof WorkspaceShell>>) {
  return (
    <div style={{ width, height }}>
      <KeyboardProvider keymap={defaultKeymap}>
        <ShellWithKeys sidebar={<DemoSidebar active="Tasks" />} {...demoTitleBar()} {...props}>
          <Page title="Tasks">
            <PageToolbar start={<Text tone="muted">Toolbar</Text>} />
            <PageContent>
              <Stack gap="2" align="start">
                <Text tone="subtle">
                  Page content. Press ⌘\ to show or hide the sidebar; while it’s hidden, point at
                  the toggle or the window’s left edge to peek at it.
                </Text>
                <Sizes />
              </Stack>
            </PageContent>
          </Page>
        </ShellWithKeys>
      </KeyboardProvider>
    </div>
  );
}

/**
 * Wide (1280px and up): the title bar across the top (the workspace and the sidebar toggle over the
 * sidebar; back, forward, the search field showing the page's title, and New over the card), the
 * docked sidebar under it, the page's card beside it.
 */
export const Wide: Story = { render: () => <Frame width={1440} height={720} /> };

/** The same in dark: the page's panel lifted off the black canvas by its 1px edge and shadow. */
export const WideDark: Story = {
  name: 'Wide (dark)',
  render: () => <Frame width={1440} height={720} />,
  globals: { theme: 'dark' },
};

const LONG_LIST = manyTasks(1000);

/**
 * A list page: the header and toolbar stay put while the 1,000-row `TaskList` in the `PageContent`
 * fills the rest of the height and scrolls itself, drawing only the rows in view: the list is the
 * page's one scroller. A Home or document page, which keeps its height, scrolls in its `PageContent`
 * instead.
 */
export const ListPage: Story = {
  render: () => (
    <div style={{ width: 1280, height: 720 }}>
      <WorkspaceShell sidebar={<DemoSidebar active="Tasks" />} {...demoTitleBar()}>
        <Page title="Tasks">
          <PageToolbar
            start={<Button value="Open">Filter</Button>}
            end={<Button value="Priority">Sort</Button>}
          />
          <PageContent layout="list">
            <TaskList tasks={LONG_LIST} />
          </PageContent>
        </Page>
      </WorkspaceShell>
    </div>
  ),
};

/**
 * A detail page: its title shows in the title bar's search field, and its header (the star and the
 * "…" menu) at the title bar's end; the document starts at the top of the card. Hiding the sidebar
 * (⌘\) moves nothing in the title bar.
 */
export const DetailPage: Story = {
  render: () => (
    <div style={{ width: 1280, height: 720 }}>
      <KeyboardProvider keymap={defaultKeymap}>
        <ShellWithKeys sidebar={<DemoSidebar active="Projects" />} {...demoTitleBar()}>
          <Page
            title="Implement OAuth2 PKCE flow"
            actions={
              <>
                <PageFavoriteButton favorite />
                <PageMenuButton>
                  <DropdownMenuItem icon={<Copy />}>Copy as Markdown</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem icon={<Delete />} variant="destructive">
                    Move to trash
                  </DropdownMenuItem>
                </PageMenuButton>
              </>
            }
          >
            <PageContent layout="document">
              <Heading level={1} variant="document">
                Implement OAuth2 PKCE flow
              </Heading>
            </PageContent>
          </Page>
        </ShellWithKeys>
      </KeyboardProvider>
    </div>
  ),
};

/**
 * The shell fades in as it appears (`duration-slow`, `ease-surface`, from 99%): in the app, after
 * the splash at startup and on a switch of workspace. Replay mounts it again.
 */
export const Entering: Story = {
  render: function Render() {
    const [key, setKey] = useState(0);
    return (
      <Stack gap="2" align="start" style={{ padding: 16 }}>
        <Button onClick={() => setKey((n) => n + 1)}>Replay</Button>
        <Frame key={key} width={1280} height={640} />
      </Stack>
    );
  },
};

/**
 * The user hid the sidebar (⌘\): the window bar takes its place at the top left, the header
 * beside it.
 * Pointing at the toggle or the left edge peeks at the drawer; clicking the toggle docks it.
 */
export const Hidden: Story = {
  render: () => <Frame width={1440} height={720} defaultCollapsed />,
};

/**
 * Compact (below 1080px): the sidebar rests hidden. Pointing at the toggle or the left edge peeks
 * at the drawer; clicking the toggle pins it open.
 */
export const Compact: Story = { render: () => <Frame width={960} height={640} /> };

/**
 * Page sizes: the shell measures the page's panel as it measures the window. In a 1,200px window
 * the docked sidebar leaves the page under `page-wide` (1,000px), so it is narrow; hiding the
 * sidebar (⌘\) widens it to wide, while the window stays medium.
 */
export const PageSizes: Story = { render: () => <Frame width={1200} height={640} /> };

/** The page size pinned (`pageSize`), as stories and tests do instead of sizing the frame. */
export const PageNarrow: Story = {
  render: () => <Frame width={1440} height={640} pageSize="narrow" />,
};

/** Compact with the drawer pinned open over the page and the backdrop behind. */
export const CompactDrawer: Story = {
  render: () => <Frame width={960} height={640} defaultDrawerOpen />,
};

/** Pins a story to a platform, whatever the toolbar says. */
function On({ platform, children }: { platform: Platform; children: React.ReactNode }) {
  return (
    <WindowFrameProvider value={{ platform, controls: 'drawn' }}>{children}</WindowFrameProvider>
  );
}

/**
 * Windows: the menu button where the traffic lights are, and Windows' caption buttons over the top
 * right (painted here), which the header's actions stop 16px short of. The search field reads
 * Ctrl+K, and announces it as its `aria-keyshortcuts` (`Control+K`; `Meta+K` on macOS).
 */
export const Windows: Story = {
  render: () => (
    <On platform="windows">
      <Frame width={1440} height={720} />
    </On>
  ),
};

/** Windows, sidebar hidden: the bar carries the menu button, the controls and the header. */
export const WindowsHidden: Story = {
  render: () => (
    <On platform="windows">
      <Frame width={1440} height={720} defaultCollapsed />
    </On>
  ),
};

/**
 * Windows with a docked sheet: the header runs the full width, and the sheet starts under it, so
 * nothing of the sheet's sits by the caption buttons.
 */
export const WindowsSheet: Story = {
  render: () => (
    <On platform="windows">
      <SheetFrame defaultOpen />
    </On>
  ),
};

/** Linux: the system frame draws its title bar above the window, so the shell's title bar has no start. */
export const Linux: Story = {
  render: () => (
    <On platform="linux">
      <Frame width={1440} height={720} />
    </On>
  ),
};

/**
 * The page's content in the docked-sheet stories: opens a task's sheet into the shell's column,
 * which opens while the sheet is in it.
 */
function DockedSheetPage({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { sheetContainer } = useWorkspaceShell();
  return (
    <PageContent>
      <Stack gap="3" align="start">
        <Button onClick={() => onOpenChange(!open)}>{open ? 'Close task' : 'Open task'}</Button>
        <Text tone="subtle">
          The sheet docks in a column at the right: the page narrows as it opens, and widens again
          once it has slid out.
        </Text>
        <Sizes />
      </Stack>
      {/* the column is there from the shell's first commit; the sheet waits for it */}
      {sheetContainer && (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent container={sheetContainer}>
            <SheetHeader onOpenAsPage={() => undefined}>Task</SheetHeader>
            <SheetBody>
              <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
              <Text tone="muted">Due Jun 24 in Auth Overhaul</Text>
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </PageContent>
  );
}

function SheetFrame({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ width: 1440, height: 720 }}>
      <WorkspaceShell sidebar={<DemoSidebar active="Tasks" />} {...demoTitleBar()}>
        <Page title="Tasks">
          <DockedSheetPage open={open} onOpenChange={setOpen} />
        </Page>
      </WorkspaceShell>
    </div>
  );
}

/**
 * A sheet docked beside the page (wide and medium windows): the page portals it into the shell's
 * column, which opens while it's there. The column opening is the page narrowing, in one move
 * (`duration-slow` in, `duration-medium` out, `ease-surface`); the sheet is a second panel beside
 * the page's.
 */
export const DockedSheet: Story = {
  render: () => <SheetFrame />,
};

/** The sheet open: two panels, 8px apart, on the canvas. */
export const DockedSheetOpen: Story = {
  name: 'Docked sheet, open',
  render: () => <SheetFrame defaultOpen />,
};

export const DockedSheetOpenDark: Story = {
  name: 'Docked sheet, open (dark)',
  render: () => <SheetFrame defaultOpen />,
  globals: { theme: 'dark' },
};

/**
 * Reduced motion (the toolbar's Motion: Reduced, as under `prefers-reduced-motion`): opening and
 * closing the sheet changes the column's width at once, to the same end state.
 */
export const DockedSheetReducedMotion: Story = {
  name: 'Docked sheet, reduced motion',
  render: () => <SheetFrame />,
  globals: { motion: 'reduce' },
};
