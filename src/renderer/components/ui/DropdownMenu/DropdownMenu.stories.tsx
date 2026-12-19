import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  CopyAsMarkdown,
  Copy,
  More,
  Notes,
  ProjectAction,
  Heading1,
  Heading2,
  LinkTo,
  List,
  Divider,
  Paragraph,
  Delete,
  MakeSubtask,
  SortOrder,
  Circle,
  None,
  Calendar,
  CalendarDate,
} from '../icons';
import { Button } from '../Button';
import { ColourBar } from '../ColourBar';
import { DatePicker } from '../DatePicker';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuFilter,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuPanel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './DropdownMenu';

const meta = {
  title: 'UI/DropdownMenu',
  component: DropdownMenu,
  decorators: [
    (Story) => (
      <div style={{ minHeight: 340 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The "…" menu of a task page: its own actions, Copy as Markdown, then Move to trash last. */
export const TaskActions: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger
        render={<Button size="icon-sm" variant="ghost" icon={More} aria-label="More actions" />}
      />
      <DropdownMenuContent>
        <DropdownMenuItem icon={ProjectAction}>Convert to project</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger icon={LinkTo}>Link to</DropdownMenuSubTrigger>
          <DropdownMenuSubContent width="sm">
            <DropdownMenuItem icon={Notes}>Note</DropdownMenuItem>
            <DropdownMenuItem icon={ProjectAction}>Project</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem icon={MakeSubtask}>Make subtask of</DropdownMenuItem>
        <DropdownMenuItem icon={Copy} shortcut="⌘D">
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={CopyAsMarkdown}>Copy as Markdown</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Delete} variant="destructive">
          Move to trash
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

/**
 * Link to ›'s meetings (`xl`, 320px): each row's day as meta on the right, plain text rather than a
 * shortcut's tracked keys, with room for the title beside it.
 */
export const MeetingRows: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger render={<Button size="sm">Link to</Button>} />
      <DropdownMenuContent width="xl">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Events</DropdownMenuLabel>
          {[
            ['Mitchell / Jesse 1:1', 'Tue, Jun 16', 'purple'],
            ['Standup', 'Mon, Jun 22', 'teal'],
            ['Sprint planning', 'Mon, Jun 22', 'indigo'],
            ['Mitchell / Jesse 1:1', 'Tue, Jun 23', 'purple'],
          ].map(([title, day, color]) => (
            <DropdownMenuItem
              key={title + day}
              icon={<ColourBar color={color} height={14} />}
              meta={day}
            >
              {title}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

/** The editor's block menu: a labelled group with shortcuts. */
export const TurnInto: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger render={<Button />}>Turn into</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Turn into</DropdownMenuLabel>
          <DropdownMenuItem icon={Paragraph}>Text</DropdownMenuItem>
          <DropdownMenuItem icon={Heading1} shortcut="#">
            Heading 1
          </DropdownMenuItem>
          <DropdownMenuItem icon={Heading2} shortcut="##">
            Heading 2
          </DropdownMenuItem>
          <DropdownMenuItem icon={List} shortcut="-">
            Bulleted list
          </DropdownMenuItem>
          <DropdownMenuItem icon={Divider} shortcut="---">
            Divider
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

function SortMenu(props: { defaultOpen?: boolean }) {
  const [sort, setSort] = useState('due');
  const [showCompleted, setShowCompleted] = useState(true);
  return (
    <DropdownMenu {...props}>
      <DropdownMenuTrigger render={<Button icon={SortOrder} value="Due date" />}>
        Sort
      </DropdownMenuTrigger>
      <DropdownMenuContent width="sm">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(String(v))}>
            <DropdownMenuRadioItem value="due">Due date</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="priority">Priority</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="created">Created</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={showCompleted} onCheckedChange={setShowCompleted}>
          Show completed
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Radio and checkbox items: the chosen ones are ticked. */
export const SortOptions: Story = {
  args: { defaultOpen: true },
  render: (args) => <SortMenu defaultOpen={args.defaultOpen} />,
};

function ControlsMenu({ defaultOpen }: { defaultOpen?: boolean }) {
  const [due, setDue] = useState('today');
  const [priorities, setPriorities] = useState(['high', 'medium']);
  const toggle = (value: string, checked: boolean) =>
    setPriorities((all) => (checked ? [...all, value] : all.filter((other) => other !== value)));
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger render={<Button>Filter</Button>} />
      <DropdownMenuContent width="sm" align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Priority</DropdownMenuLabel>
          {['high', 'medium', 'low'].map((value) => (
            <DropdownMenuCheckboxItem
              key={value}
              indicator="control"
              checked={priorities.includes(value)}
              onCheckedChange={(checked) => toggle(value, checked)}
            >
              {value[0]!.toUpperCase() + value.slice(1)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Due</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={due} onValueChange={setDue}>
            <DropdownMenuRadioItem value="today" indicator="control" closeOnClick={false}>
              Today
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="week" indicator="control" closeOnClick={false}>
              This week
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * `indicator="control"`: checkboxes and radio buttons before the labels, drawn chosen or not, for
 * a menu that stays open while several things are set in it (a list's filters).
 */
export const Controls: Story = {
  args: { defaultOpen: true },
  render: (args) => <ControlsMenu defaultOpen={args.defaultOpen} />,
};

const TASK_TITLES = [
  'Debug the user auth flow',
  'Move token storage to the keychain',
  'Benchmark note backlinks',
  'Dev seed script (meaningful data)',
  'Bare task list component',
  'graphql-codegen wiring',
  'Apollo client + custom IPC link',
  'Preload contextBridge',
  'GraphQL executor + single endpoint',
  'Minimal Pothos schema',
  'Empty states for lists',
  'Release checklist',
];

/**
 * A picker (a menu in a `DropdownMenuFilter`): its search row stays put at the top while the
 * `DropdownMenuList` scrolls below it, and what follows the list ("Remove link") stays at the foot.
 */
export const Picker: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <DropdownMenuFilter>
      <DropdownMenu {...args}>
        <DropdownMenuTrigger render={<Button>Link a task</Button>} />
        <DropdownMenuContent width="lg">
          <DropdownMenuSearch aria-label="Search tasks" placeholder="Link a task…" />
          <DropdownMenuList>
            {TASK_TITLES.map((title) => (
              <DropdownMenuItem key={title} icon={Circle}>
                {title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuList>
          <DropdownMenuEmpty>No tasks match</DropdownMenuEmpty>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={None}>Remove link</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </DropdownMenuFilter>
  ),
};

const STORY_TODAY = new Date(2026, 11, 18);

/**
 * A panel (`DropdownMenuPanel`): a submenu holding a control rather than items, the date picker
 * of a date submenu's "Pick a date… ›". The picker keeps its keys from the menu (type a date, ←
 * in the field), and picking a day closes the whole menu.
 */
export const Panel: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <div style={{ minHeight: 480 }}>
      <DropdownMenu {...args}>
        <DropdownMenuTrigger render={<Button>Task</Button>} />
        <DropdownMenuContent>
          <DropdownMenuSub defaultOpen>
            <DropdownMenuSubTrigger icon={Calendar}>Due date</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem icon={Calendar}>Today</DropdownMenuItem>
              <DropdownMenuItem icon={Calendar}>Tomorrow</DropdownMenuItem>
              <DropdownMenuSub defaultOpen>
                <DropdownMenuSubTrigger icon={CalendarDate}>Pick a date…</DropdownMenuSubTrigger>
                <DropdownMenuPanel aria-label="Due date">
                  {(close) => (
                    <DatePicker today={STORY_TODAY} quickPicks={[]} onChange={() => close()} />
                  )}
                </DropdownMenuPanel>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={None}>No date</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ),
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it opens and closes with no growth, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...TaskActions, globals: { motion: 'reduce' } };
