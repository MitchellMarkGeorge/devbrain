import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDate } from '../icons';
import { Stack } from '../../layout/Flex';
import { Button } from '../Button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from './Popover';

const meta = {
  title: 'UI/Popover',
  component: Popover,
  decorators: [
    (Story) => (
      <div style={{ minHeight: 220 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;

const content = (
  <PopoverContent>
    <Stack gap="1">
      <PopoverTitle>Due date</PopoverTitle>
      <PopoverDescription>
        Pick when this task is due. Tasks past their date show as overdue.
      </PopoverDescription>
    </Stack>
  </PopoverContent>
);

export const Default: Story = {
  render: (args) => (
    <Popover {...args}>
      <PopoverTrigger render={<Button icon={CalendarDate} />}>Due Jul 1</PopoverTrigger>
      {content}
    </Popover>
  ),
};

export const Open: Story = { ...Default, args: { defaultOpen: true } };

/**
 * Placed beside something other than a trigger (`anchor`): the calendar opens an item's card
 * beside the block clicked. Click the block to open it; Esc or a click elsewhere closes it.
 */
export const Anchored: Story = {
  render: () => {
    const [block, setBlock] = useState<HTMLElement | null>(null);
    const [open, setOpen] = useState(true);
    return (
      <>
        <div
          ref={setBlock}
          onClick={() => setOpen(true)}
          style={{
            width: 160,
            padding: '6px 10px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--item-hover)',
            cursor: 'pointer',
          }}
        >
          Design review
        </div>
        {block && (
          <Popover open={open} onOpenChange={setOpen} modal={false}>
            <PopoverContent anchor={block} side="right" sideOffset={8} initialFocus={false}>
              <Stack gap="1">
                <PopoverTitle>Design review</PopoverTitle>
                <PopoverDescription>Today, 1:00 – 2:00 PM</PopoverDescription>
              </Stack>
            </PopoverContent>
          </Popover>
        )}
      </>
    );
  },
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it opens and closes with no growth, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...Open, globals: { motion: 'reduce' } };
