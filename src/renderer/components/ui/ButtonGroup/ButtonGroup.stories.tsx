import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronDown, ChevronLeft, ChevronRight, Close, Priority } from '../icons';
import { Flex } from '../../layout/Flex';
import { Button } from '../Button';
import { ButtonGroup } from './ButtonGroup';

const meta = {
  title: 'UI/ButtonGroup',
  component: ButtonGroup,
} satisfies Meta<typeof ButtonGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The calendar stepper */
export const Stepper: Story = {
  render: () => (
    <ButtonGroup aria-label="Calendar range">
      <Button size="icon" icon={ChevronLeft} aria-label="Previous week" />
      <Button>Today</Button>
      <Button size="icon" icon={ChevronRight} aria-label="Next week" />
    </ButtonGroup>
  ),
};

/** The Settings split button */
export const SplitButton: Story = {
  render: () => (
    <ButtonGroup aria-label="Export">
      <Button>Export as JSON</Button>
      <Button size="icon" icon={ChevronDown} aria-label="More export formats" />
    </ButtonGroup>
  ),
};

/** A list toolbar's filter chip: its value, then its × */
export const FilterChip: Story = {
  render: () => (
    <ButtonGroup aria-label="Priority filter">
      <Button icon={Priority} value="High, Medium">
        Priority
      </Button>
      <Button size="icon" icon={Close} aria-label="Remove Priority filter" />
    </ButtonGroup>
  ),
};

/** One capsule on the control surface; a control pointed at takes the hover fill */
export const Variants: Story = {
  render: () => (
    <Flex gap="4">
      <ButtonGroup aria-label="Range">
        <Button>Month</Button>
        <Button>Week</Button>
        <Button>Day</Button>
      </ButtonGroup>
      <ButtonGroup aria-label="Small">
        <Button size="sm">Previous</Button>
        <Button size="sm">Next</Button>
      </ButtonGroup>
    </Flex>
  ),
};

/** Reduced motion: hover and press change the fill at once; nothing in a group ever shrinks */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  render: () => (
    <ButtonGroup aria-label="Calendar range">
      <Button size="icon" icon={ChevronLeft} aria-label="Previous week" />
      <Button>Today</Button>
      <Button size="icon" icon={ChevronRight} aria-label="Next week" />
    </ButtonGroup>
  ),
};
