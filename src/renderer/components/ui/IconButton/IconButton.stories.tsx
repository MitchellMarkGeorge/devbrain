import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Bold,
  More,
  Italic,
  LinkTo,
  Expand,
  Add,
  Search,
  NewNote,
  Favorite,
  Delete,
  Close,
} from '../icons';
import { Flex, Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../DropdownMenu';
import { TooltipProvider } from '../Tooltip';
import { IconButton } from './IconButton';

const meta = {
  title: 'UI/IconButton',
  component: IconButton,
  args: { icon: More, label: 'More actions' },
  argTypes: {
    icon: { control: false },
    size: { control: 'inline-radio', options: ['default', 'sm'] },
    variant: {
      control: 'select',
      options: ['ghost', 'default', 'primary', 'destructive', 'destructive-ghost'],
    },
    tone: { control: 'inline-radio', options: ['default', 'muted'] },
    tooltip: { control: 'boolean' },
    tooltipSide: { control: 'inline-radio', options: ['top', 'right', 'bottom', 'left'] },
    disabled: { control: 'boolean' },
  },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

const Label = ({ children }: { children: string }) => (
  <Text size="xs" tone="muted" style={{ width: 96 }}>
    {children}
  </Text>
);

/** Point at it: its label shows in a tooltip, and it is the button's accessible name too */
export const Default: Story = {};

/** Circles: 28px with a 14px icon (title bar, toolbars) and 24px with a 12px icon (sidebar, panel headers, rows) */
export const Sizes: Story = {
  render: (args) => (
    <Flex gap="3" align="center">
      <IconButton {...args} size="default" variant="default" />
      <IconButton {...args} size="sm" variant="default" />
      <IconButton {...args} size="default" />
      <IconButton {...args} size="sm" />
    </Flex>
  ),
};

/** `ghost` is the default; the other Button variants work too */
export const Variants: Story = {
  render: () => (
    <Stack gap="3">
      {(['ghost', 'default', 'primary', 'destructive'] as const).map((variant) => (
        <Flex key={variant} gap="3" align="center">
          <Label>{variant}</Label>
          <IconButton
            variant={variant}
            icon={variant === 'destructive' ? Delete : Favorite}
            label={variant === 'destructive' ? 'Move to trash' : 'Favorite'}
          />
          <IconButton variant={variant} size="sm" icon={Add} label="New task" />
          <IconButton variant={variant} size="sm" icon={Close} label="Close" />
        </Flex>
      ))}
    </Stack>
  ),
};

/** `muted` rests in `muted-foreground` and lifts on hover: panel headers, the sidebar, rows */
export const MutedTone: Story = {
  render: () => (
    <Flex gap="1" align="center">
      <IconButton tone="muted" size="sm" icon={Search} label="Search" />
      <IconButton tone="muted" size="sm" icon={NewNote} label="New" />
      <IconButton tone="muted" size="sm" icon={Expand} label="Open as page" />
      <IconButton tone="muted" size="sm" icon={Close} label="Close" />
    </Flex>
  ),
};

/** An editor toolbar: 24px buttons, the tooltips above */
export const Toolbar: Story = {
  render: () => (
    <Flex gap="1" align="center">
      <IconButton size="sm" icon={Bold} label="Bold" tooltip="Bold  ⌘B" tooltipSide="top" />
      <IconButton size="sm" icon={Italic} label="Italic" tooltip="Italic  ⌘I" tooltipSide="top" />
      <IconButton size="sm" icon={LinkTo} label="Link" tooltip="Link  ⌘K" tooltipSide="top" />
    </Flex>
  ),
};

/** A toggle: `aria-pressed` says whether it is on (the detail page's star) */
export const Toggle: Story = {
  render: () => {
    const [on, setOn] = useState(false);
    return (
      <IconButton
        icon={<Favorite size={16} strokeWidth={1.75} fill={on ? 'currentColor' : 'none'} />}
        label={on ? 'Remove from favorites' : 'Add to favorites'}
        tone="muted"
        aria-pressed={on}
        onClick={() => setOn(!on)}
      />
    );
  },
};

/** The trigger of a menu: the "…" menu at the right of a detail page's top bar */
export const MenuTrigger: Story = {
  render: () => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<IconButton icon={More} label="More actions" />} />
      <DropdownMenuContent align="end">
        <DropdownMenuItem>Convert to project</DropdownMenuItem>
        <DropdownMenuItem shortcut="⌘D">Duplicate</DropdownMenuItem>
        <DropdownMenuItem>Copy as Markdown</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" icon={Delete}>
          Move to trash
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

/** No tooltip, when something nearby already names the button */
export const WithoutTooltip: Story = {
  args: { tooltip: false, icon: Close, label: 'Clear selection' },
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** Pointed at (drawn by `data-popup-open`, as while its menu is open), on, and from the keyboard */
export const States: Story = {
  render: () => (
    <Flex gap="3" align="center">
      <IconButton icon={More} label="Rest" tooltip={false} />
      <IconButton icon={More} label="Hover" tooltip={false} data-popup-open="" />
      <IconButton icon={Favorite} label="On" tooltip={false} aria-pressed />
      <IconButton icon={More} label="Rest" tooltip={false} variant="default" />
      <IconButton icon={More} label="Hover" tooltip={false} variant="default" data-popup-open="" />
      <IconButton icon={More} label="Disabled" tooltip={false} disabled />
    </Flex>
  ),
};

/** Reduced motion: no press scale and no fades; the end states match */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  render: () => (
    <Flex gap="3" align="center">
      <IconButton icon={More} label="More" variant="default" />
      <IconButton icon={Add} label="New" />
    </Flex>
  ),
};
