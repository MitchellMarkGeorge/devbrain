import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Projects } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ProjectPicker, type PickerProject } from './ProjectPicker';

const PROJECTS: PickerProject[] = [
  { id: 'auth', name: 'Auth Overhaul', color: 'blue' },
  { id: 'api', name: 'API Gateway v2', color: 'amber' },
  { id: 'ui', name: 'User Interface Revamp', color: 'indigo' },
  { id: 'ml', name: 'ML Platform', color: 'pink' },
  { id: 'ai', name: 'AI Action Items', color: 'green' },
];

const meta = {
  title: 'Entities/ProjectPicker',
  decorators: [
    (Story) => (
      <div style={{ minHeight: 300 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The task's Project property: one project, ticked; picking closes the menu. */
export const Single: Story = {
  render: function Single() {
    const [value, setValue] = useState('auth');
    const name = PROJECTS.find((p) => p.id === value)?.name ?? 'No project';
    return (
      <ProjectPicker
        projects={PROJECTS}
        defaultOpen
        value={value}
        onValueChange={setValue}
        trigger={<Button icon={Projects}>{name}</Button>}
      />
    );
  },
};

/** Filter › Project: several projects, each ticked one kept. */
export const Multiple: Story = {
  render: function Multiple() {
    const [value, setValue] = useState<string[]>(['auth', 'api']);
    return (
      <ProjectPicker
        projects={PROJECTS}
        multiple
        defaultOpen
        value={value}
        onValueChange={setValue}
        trigger={<Button value={`${value.length}`}>Project</Button>}
      />
    );
  },
};

/** The app searching for what was typed, which hasn't answered: "Searching…", not "No match". */
export const Searching: Story = {
  render: () => (
    <ProjectPicker
      projects={[]}
      searching
      defaultOpen
      value="auth"
      trigger={<Button icon={Projects}>Auth Overhaul</Button>}
    />
  ),
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it opens and closes with no growth, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...Single, globals: { motion: 'reduce' } };
