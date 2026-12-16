import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  CalendarDate,
  Tasks,
  Notes,
  Projects,
  Heading1,
  Heading2,
  Home,
  Picture,
  List,
  Checklist,
  NumberedList,
  Divider,
  Paragraph,
  Quote,
  Search,
  Settings,
  type IconComponent,
} from '../icons';
import { Button } from '../Button';
import { ToggleGroup } from '../ToggleGroup';
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandToolbar,
} from './Command';

interface Item {
  value: string;
  label: string;
  icon: IconComponent;
  shortcut?: string;
}
interface Group {
  value: string;
  items: Item[];
  /** show a result count beside the label */
  counted?: boolean;
}

const meta = {
  title: 'UI/Command',
  component: Command,
  decorators: [
    (Story) => (
      <div style={{ minHeight: 440 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Command>;

export default meta;
type Story = StoryObj<typeof meta>;

function Results({ onPick }: { onPick?: () => void }) {
  return (
    <>
      <CommandEmpty>No results found.</CommandEmpty>
      <CommandList>
        {(group: Group) => (
          <CommandGroup
            key={group.value}
            items={group.items}
            label={group.value}
            count={group.counted ? group.items.length : undefined}
          >
            <CommandCollection>
              {(item: Item) => (
                <CommandItem
                  key={item.value}
                  value={item}
                  icon={item.icon}
                  shortcut={item.shortcut}
                  onClick={onPick}
                >
                  {item.label}
                </CommandItem>
              )}
            </CommandCollection>
          </CommandGroup>
        )}
      </CommandList>
    </>
  );
}

const slashGroups: Group[] = [
  {
    value: 'Basic blocks',
    items: [
      { value: 'text', label: 'Text', icon: Paragraph },
      { value: 'h1', label: 'Heading 1', icon: Heading1, shortcut: '#' },
      { value: 'h2', label: 'Heading 2', icon: Heading2, shortcut: '##' },
      { value: 'quote', label: 'Quote', icon: Quote, shortcut: '>' },
    ],
  },
  {
    value: 'List blocks',
    items: [
      { value: 'bullets', label: 'Bulleted list', icon: List, shortcut: '-' },
      { value: 'numbers', label: 'Numbered list', icon: NumberedList, shortcut: '1.' },
      { value: 'todo', label: 'To-do list', icon: Checklist, shortcut: '[]' },
    ],
  },
  {
    value: 'Media',
    items: [{ value: 'image', label: 'Image', icon: Picture }],
  },
  {
    value: 'Others',
    items: [{ value: 'divider', label: 'Divider', icon: Divider, shortcut: '---' }],
  },
];

/** The editor's slash menu: an inline Command. */
export const SlashMenu: Story = {
  args: { items: slashGroups },
  render: (args) => (
    <Command {...args} items={slashGroups}>
      <CommandInput placeholder="Search blocks…" />
      <Results />
    </Command>
  ),
};

const searchGroups: Group[] = [
  {
    value: 'Tasks',
    counted: true,
    items: [
      { value: 't1', label: 'Ship the onboarding flow', icon: Tasks },
      { value: 't2', label: 'Review calendar sync PR', icon: Tasks },
      { value: 't3', label: 'Write the Q3 roadmap', icon: Tasks },
    ],
  },
  {
    value: 'Notes',
    counted: true,
    items: [{ value: 'n1', label: 'Q3 planning notes', icon: Notes }],
  },
  {
    value: 'Projects',
    counted: true,
    items: [{ value: 'p1', label: 'DevBrain app', icon: Projects }],
  },
  {
    value: 'Go to',
    items: [
      { value: 'home', label: 'Home', icon: Home, shortcut: 'g h' },
      { value: 'calendar', label: 'Calendar', icon: CalendarDate, shortcut: 'g c' },
      { value: 'settings', label: 'Settings', icon: Settings, shortcut: '⌘,' },
    ],
  },
];

// the type filter: ToggleGroup's outline variant, each type with its icon and result count
function TypeFilter() {
  const [type, setType] = useState('all');
  return (
    <CommandToolbar>
      <ToggleGroup
        variant="views"
        size="sm"
        aria-label="Result type"
        value={type}
        onValueChange={setType}
        items={[
          { value: 'all', label: 'All' },
          { value: 'tasks', label: 'Tasks', icon: Tasks, count: 3 },
          { value: 'notes', label: 'Notes', icon: Notes, count: 1 },
          { value: 'projects', label: 'Projects', icon: Projects, count: 1 },
          { value: 'events', label: 'Events', icon: CalendarDate, count: 0 },
        ]}
      />
    </CommandToolbar>
  );
}

function SearchPalette({ defaultOpen }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  return (
    <>
      <Button icon={Search} value="⌘K" onClick={() => setOpen(true)}>
        Search
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command bare items={searchGroups}>
          <CommandInput placeholder="Search tasks, notes, projects and events…" />
          <TypeFilter />
          <Results onPick={() => setOpen(false)} />
        </Command>
      </CommandDialog>
    </>
  );
}

/** ⌘K search: the search row, the type filter, then result groups with counts. */
export const SearchDialog: Story = {
  args: { items: searchGroups },
  render: () => <SearchPalette />,
};

export const SearchDialogOpen: Story = {
  args: { items: searchGroups },
  render: () => <SearchPalette defaultOpen />,
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it appears and goes with no rise, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...SearchDialogOpen, globals: { motion: 'reduce' } };
