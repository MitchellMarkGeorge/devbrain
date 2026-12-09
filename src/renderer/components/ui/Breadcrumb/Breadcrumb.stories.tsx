import type { Meta, StoryObj } from '@storybook/react-vite';
import { Notes, Projects } from '../Icon/icons';
import { Breadcrumb } from './Breadcrumb';

const meta = {
  title: 'UI/Breadcrumb',
  component: Breadcrumb,
  args: {
    items: [
      { label: 'Projects', href: '#' },
      { label: 'Onboarding rewrite', icon: Projects, iconColor: 'var(--swatch-blue)' },
    ],
  },
} satisfies Meta<typeof Breadcrumb>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Note: Story = {
  args: {
    items: [
      { label: 'Notes', href: '#' },
      { label: 'Q3 roadmap', icon: Notes },
    ],
  },
};

export const ThreeLevels: Story = {
  args: {
    items: [
      { label: 'Projects', href: '#' },
      { label: 'Onboarding rewrite', href: '#' },
      { label: 'Ship the welcome screen', icon: Notes },
    ],
  },
};

/** In a narrow bar the middle items shorten first; the first and last keep their names */
export const Narrow: Story = {
  args: {
    items: [
      { label: 'Projects', href: '#' },
      { label: 'A project with a very long name indeed', href: '#' },
      { label: 'Write the migration guide for calendars', icon: Notes },
    ],
  },
  decorators: [(Story) => <div style={{ width: 360 }}>{Story()}</div>],
};
