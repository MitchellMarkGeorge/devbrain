import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDate, Time, Repeat, Meeting, More, Favorite, Delete, Restore } from '../icons';
import { Flex, Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { Button } from '../Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../DropdownMenu';
import { IconButton } from '../IconButton';
import { Icon } from '../Icon';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetItemTitle,
  SheetItemTitleInput,
  SheetTrigger,
} from './Sheet';

const meta = {
  title: 'UI/Sheet',
  component: Sheet,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

function EventDetails() {
  return (
    <SheetBody>
      <SheetItemTitle barColor="blue">Mitchell / Jesse 1:1</SheetItemTitle>
      <Stack gap="2">
        {[
          [CalendarDate, 'Today'],
          [Time, '10:00 – 10:30 AM'],
          [Repeat, 'Every week on Monday'],
        ].map(([icon, label]) => (
          <Flex key={label as string} gap="2" align="center">
            <Icon icon={icon as typeof Time} style={{ color: 'var(--muted-foreground)' }} />
            <Text>{label as string}</Text>
          </Flex>
        ))}
      </Stack>
      <Button icon={Meeting} size="sm" style={{ alignSelf: 'flex-start' }}>
        Join
      </Button>
    </SheetBody>
  );
}

/** Docked inside a layout column: the page narrows beside it. */
function DockedExample({ defaultOpen }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const column = useRef<HTMLDivElement>(null);
  return (
    <div style={{ display: 'flex', height: 480 }}>
      <div style={{ flex: 1, padding: 24 }}>
        <Button onClick={() => setOpen(!open)}>{open ? 'Close details' : 'Event details'}</Button>
      </div>
      <div
        ref={column}
        style={{
          position: 'relative',
          width: open ? 'var(--sheet-width)' : 0,
          transition: 'width var(--duration-slow) var(--ease-surface)',
        }}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent container={column}>
          <SheetHeader onOpenAsPage={() => undefined}>Event</SheetHeader>
          <EventDetails />
        </SheetContent>
      </Sheet>
    </div>
  );
}

export const Docked: Story = { render: () => <DockedExample defaultOpen /> };

export const Overlay: Story = {
  render: (args) => (
    <div style={{ height: 480, padding: 24 }}>
      <Sheet {...args} variant="overlay">
        <SheetTrigger render={<Button />}>Event details</SheetTrigger>
        <SheetContent>
          <SheetHeader onOpenAsPage={() => undefined}>Event</SheetHeader>
          <EventDetails />
        </SheetContent>
      </Sheet>
    </div>
  ),
};

export const OverlayOpen: Story = { ...Overlay, args: { defaultOpen: true } };

/**
 * An event with unsaved changes: Discard and Save in a bar at the sheet's foot, which stays put
 * while the body scrolls. Either closes it, and Change event opens it again; under the toolbar's
 * Motion › Reduced it comes and goes at once
 */
export const UnsavedChanges: Story = {
  render: () => {
    const column = useRef<HTMLDivElement>(null);
    const [changed, setChanged] = useState(true);
    return (
      <div style={{ display: 'flex', height: 480 }}>
        <div style={{ flex: 1, padding: 24 }}>
          <Button onClick={() => setChanged(true)}>Change event</Button>
        </div>
        <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader>Event</SheetHeader>
            <EventDetails />
            <SheetFooter open={changed} status="Event changed">
              <Button size="sm" onClick={() => setChanged(false)}>
                Discard
              </Button>
              <Button size="sm" variant="primary" keys="⌘↵" onClick={() => setChanged(false)}>
                Save
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </div>
    );
  },
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it appears and goes with no rise, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...OverlayOpen, globals: { motion: 'reduce' } };

/** The header alone, in a docked column, for the header stories. */
function HeaderExample({ children }: { children: React.ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', height: 280 }}>
      <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
      <Sheet open>
        <SheetContent container={column}>
          {children}
          <SheetBody>
            <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/**
 * The title edited in place (`SheetItemTitleInput`): a long one wraps onto more lines at the
 * sheet's width, as the page's title does, rather than ending in "…".
 */
export const LongTitle: Story = {
  name: 'Body – a long title, edited in place',
  render: () => {
    const column = useRef<HTMLDivElement>(null);
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end', height: 280 }}>
        <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader>Task</SheetHeader>
            <SheetBody>
              <SheetItemTitle>
                <SheetItemTitleInput
                  aria-label="Title"
                  defaultValue="Ship proration for mid-cycle plan changes, with the invoice preview"
                />
              </SheetItemTitle>
            </SheetBody>
          </SheetContent>
        </Sheet>
      </div>
    );
  },
};

/**
 * The header's `actions`: the item's "…" menu between its name and "open as page", the page's own
 * menu with Add to favorites first.
 */
export const HeaderActions: Story = {
  name: 'Header – the item\'s "…" menu',
  render: () => (
    <HeaderExample>
      <SheetHeader
        onOpenAsPage={() => undefined}
        actions={
          <DropdownMenu defaultOpen modal={false}>
            <DropdownMenuTrigger
              render={<IconButton tone="muted" icon={More} label="More actions" />}
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem icon={Favorite}>Add to favorites</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={Delete} variant="destructive">
                Move to trash
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      >
        Task
      </SheetHeader>
    </HeaderExample>
  ),
};

/** A trashed item's header: Delete forever and Restore as its `actions`, as its page's title bar. */
export const HeaderTrashed: Story = {
  name: 'Header – a trashed item',
  render: () => (
    <HeaderExample>
      <SheetHeader
        onOpenAsPage={() => undefined}
        actions={
          <>
            <Button size="sm" variant="destructive-ghost" icon={Delete}>
              Delete forever
            </Button>
            <Button size="sm" icon={Restore}>
              Restore
            </Button>
          </>
        }
      >
        Task
      </SheetHeader>
    </HeaderExample>
  ),
  globals: { theme: 'dark' },
};
