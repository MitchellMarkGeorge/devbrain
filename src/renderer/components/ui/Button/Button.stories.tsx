import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent } from 'storybook/test';
import { Sort, More, Filter, Add, Favorite, Delete } from '../icons';
import { Flex, Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { Button, type ButtonVariant } from './Button';

const meta = {
  title: 'UI/Button',
  component: Button,
  args: { children: 'New task' },
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'primary', 'ghost', 'destructive', 'destructive-ghost', 'link'],
    },
    size: { control: 'select', options: ['sm', 'default', 'lg', 'icon', 'icon-sm'] },
    disabled: { control: 'boolean' },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/**
 * Capsules. Default is the control surface, as pills and filter chips are; primary is the text
 * colour filled, one per view; ghost has no surface until pointed at; destructive is red text,
 * tinted red on hover, never solid.
 */
export const Variants: Story = {
  render: () => (
    <Flex gap="3" wrap="wrap" align="center">
      <Button variant="primary" icon={Add} keys="C">
        New task
      </Button>
      <Button icon={Filter}>Filter</Button>
      <Button variant="ghost">Clear</Button>
      <Button variant="destructive" icon={Delete}>
        Move to trash
      </Button>
      <Button variant="destructive-ghost" icon={Delete}>
        Delete event
      </Button>
      <Button variant="link">View all tasks →</Button>
    </Flex>
  ),
};

/** 24px (`sm`, 12px text, 12px icon), 28px (default, 13px, 14px icon) and 32px (`lg`) */
export const Sizes: Story = {
  render: () => (
    <Flex gap="3" align="center">
      <Button size="sm" icon={Add}>
        Small, 24
      </Button>
      <Button icon={Add}>Default, 28</Button>
      <Button size="lg" icon={Add}>
        Large, 32
      </Button>
      <Button size="sm" variant="primary">
        Join
      </Button>
      <Button size="lg" variant="primary" keys="⌘↵">
        Create task
      </Button>
    </Flex>
  ),
};

const VARIANTS: ButtonVariant[] = ['default', 'primary', 'ghost', 'destructive'];

function StateLabel({ children }: { children: string }) {
  return (
    <Text size="xs" tone="muted" style={{ width: 88 }}>
      {children}
    </Text>
  );
}

/**
 * Each variant at rest, pointed at (drawn here by `data-popup-open`, the look a button keeps
 * while its menu is open), on (`aria-pressed`, a default or ghost toggle: the pressed fill), and
 * disabled. Hold a button for the press; focus is its own story.
 */
export const States: Story = {
  render: () => (
    <Stack gap="3">
      {VARIANTS.map((variant) => (
        <Flex key={variant} gap="3" align="center">
          <StateLabel>{variant}</StateLabel>
          <Button variant={variant}>Rest</Button>
          <Button variant={variant} data-popup-open="">
            Hover
          </Button>
          {(variant === 'default' || variant === 'ghost') && (
            <Button variant={variant} aria-pressed>
              On
            </Button>
          )}
          <Button variant={variant} disabled>
            Disabled
          </Button>
        </Flex>
      ))}
    </Stack>
  ),
};

/** The focus ring, from the keyboard: 2px of the panel, then 2px of the accent, outside the edge */
export const Focus: Story = {
  render: () => (
    <Flex gap="3" align="center">
      <Button variant="primary">Primary</Button>
      <Button>Default</Button>
      <Button variant="ghost">Ghost</Button>
    </Flex>
  ),
  play: async () => {
    await userEvent.tab();
    await userEvent.tab();
  },
};

/** A shortcut after the label, in the secondary grey; it reads "Ctrl+Enter" off macOS */
export const WithKeys: Story = {
  render: () => (
    <Flex gap="3" align="center">
      <Button keys="C" icon={Add}>
        New task
      </Button>
      <Button variant="primary" keys="⌘↵">
        Create task
      </Button>
      <Button size="sm" keys="⌘Z">
        Undo
      </Button>
    </Flex>
  ),
};

/** Icon-only buttons are circles; prefer `IconButton`, which names them */
export const IconOnly: Story = {
  args: { children: undefined },
  render: (args) => (
    <Flex gap="3" align="center">
      <Button {...args} size="icon" icon={Favorite} aria-label="Favorite" />
      <Button {...args} size="icon-sm" variant="ghost" icon={More} aria-label="More" />
      <Button {...args} size="icon-sm" variant="ghost" icon={Add} aria-label="New" />
    </Flex>
  ),
};

export const ToolbarValue: Story = {
  render: () => (
    <Flex direction="column" gap="3">
      <Flex gap="2">
        <Button icon={Filter} value="Today">
          Filter
        </Button>
        <Button icon={Sort} value="Due date">
          Sort
        </Button>
      </Flex>
      {/*
        the compact toolbar of a narrow window: values hidden (point at a button for its value),
        labels keep their toolbar look, and a filter that is on (`active`) draws pressed
      */}
      <Flex gap="2">
        <Button icon={Filter} value="Today" hideValue active>
          Filter
        </Button>
        <Button icon={Sort} value="Due date" hideValue>
          Sort
        </Button>
      </Flex>
    </Flex>
  ),
};

/**
 * A toggle that is on (`aria-pressed`) keeps the pressed fill: here a toolbar filter in a compact
 * window. Hold any button to see the press: it shrinks to 97% (none under reduced motion).
 */
export const Toggle: Story = {
  render: () => {
    const [on, setOn] = useState(true);
    return (
      <Flex gap="2" align="center">
        <Button icon={Filter} aria-pressed={on} onClick={() => setOn(!on)}>
          Filter
        </Button>
        <Button variant="ghost" aria-pressed={!on} onClick={() => setOn(!on)}>
          Ghost toggle
        </Button>
      </Flex>
    );
  },
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** Rendered as a link (`render={<a />}`, or a router `Link`): it looks like the button, no underline. */
export const AsLink: Story = {
  render: () => (
    <Flex gap="2">
      <Button render={<a href="#create" />} nativeButton={false} icon={Add}>
        Create workspace
      </Button>
      <Button render={<a href="#all" />} nativeButton={false} variant="link">
        All workspaces
      </Button>
    </Flex>
  ),
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): hover still fades its fill, but a press no
 * longer shrinks the button (`press-scale` is 1) and every duration is 0ms. The end states match.
 */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  render: () => (
    <Flex gap="3" align="center">
      <Button variant="primary" icon={Add} keys="C">
        New task
      </Button>
      <Button icon={Filter}>Filter</Button>
      <Button variant="ghost">Clear</Button>
    </Flex>
  ),
};
