import type { Meta, StoryObj } from '@storybook/react-vite';
import { Flex } from '../../layout/Flex';
import { SourcePill } from './SourcePill';

const meta = {
  title: 'Entities/SourcePill',
  component: SourcePill,
  args: { provider: 'linear', children: 'ENG-124' },
  argTypes: {
    provider: { control: 'inline-radio', options: ['linear', 'github', 'google-calendar'] },
    detached: { control: 'boolean' },
  },
} satisfies Meta<typeof SourcePill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Providers: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <SourcePill provider="linear">ENG-124</SourcePill>
      <SourcePill provider="github">devbrain#89</SourcePill>
    </Flex>
  ),
};

/** A detached copy: the mark at half strength and a dashed edge. Its tooltip says "Detached". */
export const Detached: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <SourcePill provider="linear">ENG-124</SourcePill>
      <SourcePill provider="linear" detached>
        ENG-124
      </SourcePill>
      <SourcePill provider="linear" detached>
        Linear
      </SourcePill>
    </Flex>
  ),
};

/** A synced event has no key: the pill names the provider, under the event's title in its sheet */
export const GoogleCalendar: Story = {
  args: { provider: 'google-calendar', children: 'Google Calendar' },
};

/** 24px, and 22px (`size="sm"`) in a list row or a card, beside the row's other pills */
export const Sizes: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <SourcePill provider="linear">ENG-124</SourcePill>
      <SourcePill provider="linear" size="sm">
        ENG-124
      </SourcePill>
      <SourcePill provider="linear" size="sm" detached>
        ENG-124
      </SourcePill>
    </Flex>
  ),
};

/** Pointed at, drawn by `data-popup-open` (the look it keeps while its hover card is open) */
export const Hover: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <SourcePill provider="linear">ENG-124</SourcePill>
      <SourcePill provider="linear" data-popup-open="">
        ENG-124
      </SourcePill>
    </Flex>
  ),
};

/** Reduced motion: a press no longer shrinks the pill */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
};
