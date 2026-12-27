import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TaskList, type TaskListGroup } from '@renderer/components/lists/TaskList';
import { TooltipProvider } from '@renderer/components/ui/Tooltip';
import { sampleTask } from '@renderer/components/lists/TaskRow/fixtures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom lays nothing out, so a virtualized list draws no rows: every element measures as a
// window instead, as in the routing tests' harness
const BOX = { x: 0, y: 0, top: 0, left: 0, width: 1024, height: 768, right: 1024, bottom: 768 };
Element.prototype.getBoundingClientRect = () => ({ ...BOX, toJSON: () => BOX }) as DOMRect;
for (const [name, value] of [
  ['offsetWidth', BOX.width],
  ['offsetHeight', BOX.height],
  ['clientWidth', BOX.width],
  ['clientHeight', BOX.height],
] as const) {
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
}

// A group's heading and rows are drawn in one box, so a row that changes group is drawn anew in
// the other group's box. Focus goes with it, rather than falling to the window's body.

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
  vi.restoreAllMocks();
});

const tasks = ['One', 'Two', 'Three', 'Four'].map((title) => sampleTask({ title }));
const groups = (first: number[], second: number[]): TaskListGroup[] => [
  { id: 'todo', heading: 'To do', tasks: first.map((i) => tasks[i]) },
  { id: 'doing', heading: 'In progress', tasks: second.map((i) => tasks[i]) },
];
const draw = (list: TaskListGroup[]) =>
  act(async () =>
    root.render(createElement(TooltipProvider, null, createElement(TaskList, { groups: list }))),
  );
const row = (index: number) =>
  container.querySelector<HTMLElement>(`[data-task-id="${tasks[index].id}"]`)!;

describe('a grouped TaskList', () => {
  it("draws each group's heading and rows in one rowgroup", async () => {
    await draw(groups([0, 1], [2, 3]));
    const boxes = [...container.querySelectorAll('[role="rowgroup"]')];
    expect(boxes).toHaveLength(2);
    expect(boxes[0].contains(row(1))).toBe(true);
    expect(boxes[1].contains(row(2))).toBe(true);
    expect(boxes.map((box) => box.firstElementChild?.textContent)).toEqual([
      'To do',
      'In progress',
    ]);
  });

  it.each([
    ['down', [0, 1], [2, 3], [0], [1, 2, 3], 1],
    ['up', [0, 1], [2, 3], [0, 1, 2], [3], 2],
  ])('keeps focus on a row that moves %s to another group', async (_, a, b, c, d, moved) => {
    await draw(groups(a, b));
    act(() => row(moved).focus());
    expect(document.activeElement).toBe(row(moved));
    await draw(groups(c, d));
    expect(document.activeElement).toBe(row(moved));
  });
});

// The list's viewport takes focus when it is tabbed into, and when its own ground is clicked (a
// group's heading, the gap under the rows). Only the first goes to the focused row, scrolling it
// into view: a click in a list scrolled away from that row must leave it where it is.
describe('a TaskList whose viewport takes focus', () => {
  // what the browser says of the focus just taken: a click's never matches :focus-visible
  function focusFrom(source: 'pointer' | 'keyboard') {
    const matches = HTMLElement.prototype.matches;
    vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return selector === ':focus-visible' ? source === 'keyboard' : matches.call(this, selector);
    });
  }
  const viewportOf = () => row(0).closest<HTMLElement>('[tabindex]:not([role="row"])')!;

  it('goes to the focused row when tabbed into', async () => {
    await draw(groups([0, 1], [2, 3]));
    const viewport = container.querySelector<HTMLElement>('[role="grid"]') ?? viewportOf();
    focusFrom('keyboard');
    act(() => viewport.focus());
    expect(document.activeElement).toBe(row(0));
  });

  it('stays where it is when its ground is clicked', async () => {
    await draw(groups([0, 1], [2, 3]));
    const viewport = container.querySelector<HTMLElement>('[role="grid"]') ?? viewportOf();
    focusFrom('pointer');
    act(() => viewport.focus());
    expect(document.activeElement).toBe(viewport);
  });
});
