import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { toDateString } from '@common/dates';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import { ListRow } from '@renderer/components/lists/ListRow';
import { TaskRow } from '@renderer/components/lists/TaskRow';
import { sampleTask } from '@renderer/components/lists/TaskRow/fixtures';
import { LinkedTaskRow } from '@renderer/components/lists/LinkedTaskRow';
import { ProjectCard } from '@renderer/components/projects/ProjectCard';
import { HomeMeetingRow, HomeRow } from '@renderer/components/home/HomeRow';
import { DropdownMenuItem } from '@renderer/components/ui/DropdownMenu';
import { SelectionBar, SelectionBarAction } from '@renderer/components/lists/SelectionBar';
import { StatusIcon } from '@renderer/components/entities/StatusIcon';
import { PriorityIcon } from '@renderer/components/entities/PriorityIcon';
import { Add } from '@renderer/components/ui/icons';
import { DropdownMenu, DropdownMenuContent } from '@renderer/components/ui/DropdownMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The roles and names screen readers get from the rows, cards and pills (review 4.3: X1, X4, X5,
// KS3): a grid's rows each hold one cell, an item that opens holds no control inside another, and
// a name is what is shown, without its key hints or an icon read twice.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const draw = (element: ReactElement) => act(() => root.render(element));
const grid = (...rows: ReactElement[]) =>
  createElement('div', { role: 'grid', 'aria-label': 'Rows' }, ...rows);
/** The name aria-labelledby gives: the texts of the elements it lists. */
const labelledBy = (element: Element) =>
  (element.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

describe("a grid's rows", () => {
  it('ListRow: a row holding one cell, named by its title and described by its meta', () => {
    draw(
      grid(
        createElement(ListRow, {
          title: 'Design notes',
          excerpt: 'The flow…',
          meta: '2h ago',
          onSelect: () => {},
        }),
      ),
    );
    const row = container.querySelector('[role="row"]')!;
    expect(row.parentElement?.getAttribute('role')).toBe('grid');
    const cells = row.querySelectorAll(':scope > [role="gridcell"]');
    expect(cells).toHaveLength(1);
    // everything the row draws is in its cell
    expect(row.children).toHaveLength(1);
    expect(labelledBy(row)).toBe('Design notes');
    expect(document.getElementById(row.getAttribute('aria-describedby')!)?.textContent).toBe(
      '2h ago',
    );
  });

  it('TaskRow: a row holding one cell, named by its title, its due date describing it', () => {
    draw(
      grid(
        createElement(TaskRow, {
          task: sampleTask({
            title: 'Ship the fix',
            dueDate: toDateString(new Date(2026, 11, 15)),
            priority: TaskPriority.HIGH,
          }),
          onStatusChange: () => {},
        }),
      ),
    );
    const row = container.querySelector('[role="row"]')!;
    expect(row.querySelectorAll(':scope > [role="gridcell"]')).toHaveLength(1);
    expect(row.children).toHaveLength(1);
    expect(labelledBy(row)).toBe('Ship the fix');
    expect(row.getAttribute('aria-describedby')).not.toBeNull();
  });
});

describe('an item that opens, holding a control', () => {
  it('LinkedTaskRow: the title opens it; the status button is beside it, not inside a button', () => {
    const onOpen = vi.fn();
    draw(
      createElement(LinkedTaskRow, {
        task: {
          title: 'Rotate keys',
          status: TaskStatus.NOT_STARTED,
          dueDate: null,
          external: null,
        },
        onStatusChange: () => {},
        onOpen,
      }),
    );
    const row = container.firstElementChild!;
    expect(row.getAttribute('role')).toBeNull();
    expect(row.hasAttribute('tabindex')).toBe(false);
    const buttons = [...row.querySelectorAll('button')];
    const open = buttons.find((button) => button.textContent === 'Rotate keys')!;
    const status = row.querySelector('button[aria-label^="Status"]')!;
    expect(open.contains(status)).toBe(false);
    expect(status.contains(open)).toBe(false);
    act(() => open.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('ProjectCard: with onOpen, the name is the button; the status pill is its sibling', () => {
    const onOpen = vi.fn();
    draw(
      createElement(ProjectCard, {
        project: {
          title: 'Auth Overhaul',
          color: null,
          status: ProjectStatus.ACTIVE,
          dueDate: null,
          completedAt: null,
          description: null,
        },
        onOpen,
        statusPill: createElement('button', { type: 'button' }, 'In progress'),
      }),
    );
    const card = container.firstElementChild!;
    expect(card.getAttribute('role')).toBeNull();
    expect(card.hasAttribute('tabindex')).toBe(false);
    const open = [...card.querySelectorAll('button')].find(
      (b) => b.textContent === 'Auth Overhaul',
    )!;
    const pill = [...card.querySelectorAll('button')].find((b) => b.textContent === 'In progress')!;
    expect(open.contains(pill)).toBe(false);
    act(() => open.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("Home's rows: no row role; the title is the button that opens it, Join beside it", () => {
    const onOpen = vi.fn();
    const onJoin = vi.fn();
    const now = new Date();
    draw(
      createElement(
        'div',
        null,
        createElement(HomeMeetingRow, {
          event: {
            title: 'Standup',
            startAt: new Date(now.getTime() + 60_000),
            endAt: new Date(now.getTime() + 900_000),
            allDay: false,
            meetingUrl: 'https://meet.example.com/x',
            color: null,
          },
          onOpen,
          onJoin,
        }),
        createElement(HomeRow, { icon: null, title: 'Auth Overhaul', onOpen }),
      ),
    );
    expect(container.querySelector('[role="row"]')).toBeNull();
    const buttons = [...container.querySelectorAll('button')];
    const meeting = buttons.find((b) => b.textContent === 'Standup')!;
    const join = buttons.find((b) => b.textContent === 'Join')!;
    expect(meeting.contains(join)).toBe(false);
    act(() => meeting.click());
    act(() => buttons.find((b) => b.textContent === 'Auth Overhaul')!.click());
    expect(onOpen).toHaveBeenCalledTimes(2);
    act(() => join.click());
    expect(onJoin).toHaveBeenCalledTimes(1);
  });
});

describe('names without key hints or icons read twice', () => {
  it("a menu item's shortcut is hidden and given as aria-keyshortcuts", () => {
    draw(
      createElement(
        DropdownMenu,
        { open: true },
        createElement(
          DropdownMenuContent,
          { 'aria-label': 'New' },
          createElement(DropdownMenuItem, { icon: Add, shortcut: '⌘⇧N' }, 'New task'),
        ),
      ),
    );
    const item = document.querySelector('[role="menuitem"]')!;
    expect(item.getAttribute('aria-keyshortcuts')).toBe('Meta+Shift+N');
    const shortcut = [...item.querySelectorAll('[aria-hidden]')].find((el) =>
      el.textContent?.includes('⌘'),
    );
    expect(shortcut).toBeDefined();
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('New');
  });

  it("a selection bar action's key is not drawn, and given as aria-keyshortcuts", () => {
    // an action is a button of the bar's toolbar, so it is drawn in a bar
    draw(
      createElement(SelectionBar, {
        count: 1,
        showMore: false,
        actions: createElement(SelectionBarAction, { icon: Add, label: 'Status', keys: 'S' }),
      }),
    );
    const button = container.querySelector('button')!;
    expect(button.getAttribute('aria-keyshortcuts')).toBe('S');
    // the key is not drawn in the button (docs/copy.md)
    expect(button.querySelector('kbd')).toBeNull();
    expect(button.textContent).toBe('Status');
  });

  it('a decorative status or priority icon is hidden; otherwise it names itself', () => {
    draw(
      createElement(
        'div',
        null,
        createElement(StatusIcon, { status: TaskStatus.IN_PROGRESS, decorative: true }),
        createElement(StatusIcon, { status: TaskStatus.COMPLETED, decorative: true }),
        createElement(StatusIcon, { status: TaskStatus.NOT_STARTED, decorative: true }),
        createElement(PriorityIcon, { priority: TaskPriority.HIGH, decorative: true }),
      ),
    );
    for (const svg of container.querySelectorAll('svg')) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.hasAttribute('aria-label')).toBe(false);
      expect(svg.getAttribute('role')).toBeNull();
    }
    draw(createElement(PriorityIcon, { priority: TaskPriority.HIGH }));
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('High priority');
  });
});
