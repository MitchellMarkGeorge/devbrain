import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Alert, Circle } from '@renderer/components/ui/icons';
import { filterSummary } from '../../components/lists/ListToolbar/ListToolbar';
import { TooltipProvider } from '../../components/ui/Tooltip';
import {
  ListFilterButton,
  ListFilterRow,
  type ListFilterField,
  type ListMultiFilterField,
  type ListFiltersProps,
} from '../../components/lists/ListToolbar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A list's filters: the row under the header with a chip for each one that is set, "+ Filter" and
// Clear (`ListFilterRow`), and the Filter button, at the header's end beside Display, whose menu
// adds and changes them.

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

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma' },
];

const field = (id: string, value?: string): ListFilterField => ({
  id,
  label: id,
  icon: Circle,
  options: OPTIONS,
  value,
  onChange: vi.fn(),
});

/** A field that holds several values. */
const multi = (id: string, value: string[] = []): ListMultiFilterField => ({
  id,
  label: id,
  icon: Circle,
  options: OPTIONS,
  multiple: true,
  value,
  onChange: vi.fn(),
});

// the toolbar's two pieces over the same fields, as a page draws them
const render = (props: Partial<ListFiltersProps> & Pick<ListFiltersProps, 'fields'>) =>
  act(() =>
    root.render(
      createElement(
        TooltipProvider,
        null,
        createElement(
          Fragment,
          null,
          createElement(ListFilterRow, { onClear: () => {}, ...props }),
          createElement(ListFilterButton, { onClear: () => {}, ...props }),
        ),
      ),
    ),
  );
const button = () => container.querySelector<HTMLElement>('button[aria-label="Filter"]');
const chips = () => [...container.querySelectorAll('[data-chip]')];
const clear = () => container.querySelector<HTMLElement>('[aria-label="Clear filters"]');

const pointer = (target: Element | null, type: string) =>
  target?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
const press = (target: Element | null) =>
  act(() => {
    pointer(target, 'pointerdown');
    pointer(target, 'mousedown');
    pointer(target, 'pointerup');
    pointer(target, 'mouseup');
    pointer(target, 'click');
  });
const items = (role: string) => [...document.body.querySelectorAll(`[role="${role}"]`)];
const item = (role: string, label: string) =>
  items(role).find((element) => element.textContent === label) ?? null;
/** Opens the Filter menu, then the submenu of the field whose item starts with `label`. */
const openField = (label: string) => {
  press(button());
  press(items('menuitem').find((element) => element.textContent?.startsWith(label)) ?? null);
};

describe('the filters’ row and the Filter button', () => {
  it('draws nothing while no filter is set', () => {
    render({ fields: [field('Priority'), field('Due')] });
    expect(chips()).toEqual([]);
    expect(clear()).toBeNull();
    // the Filter button is the toolbar's only control for them
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('draws a chip for each filter that is set, in the fields’ order, then Clear', () => {
    render({
      fields: [multi('Priority', ['a', 'b']), field('Due'), multi('Link', ['c', 'b', 'a'])],
    });
    expect(chips().map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Priority filter',
      'Link filter',
    ]);
    // each chip's value and its ×, "+ Filter", Clear, then the Filter button at the toolbar's end
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Priority Alpha, Beta',
      '',
      'Link Alpha +2',
      '',
      ' Filter',
      'Clear',
      'Filter',
    ]);
    expect([...container.querySelectorAll('button')].at(-1)).toBe(button());
  });

  it('removes a filter from its chip’s ×', () => {
    const priority = multi('Priority', ['a', 'b']);
    const due = field('Due', 'a');
    render({ fields: [priority, due] });
    act(() =>
      container.querySelector<HTMLElement>('[aria-label="Remove Priority filter"]')!.click(),
    );
    expect(priority.onChange).toHaveBeenCalledWith([]);
    act(() => container.querySelector<HTMLElement>('[aria-label="Remove Due filter"]')!.click());
    expect(due.onChange).toHaveBeenCalledWith(undefined);
  });

  it('opens a field’s values from its chip, with no "Any": the × removes the filter', () => {
    const priority = multi('Priority', ['c', 'a']);
    render({ fields: [priority, field('Due', 'a')] });
    press(chips()[0]!.querySelector('button'));
    expect(items('menuitemcheckbox').map((element) => element.textContent)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);
    press(item('menuitemcheckbox', 'Beta'));
    expect(priority.onChange).toHaveBeenLastCalledWith(['a', 'b', 'c']);
    // ticking leaves the chip's menu open
    expect(items('menuitemcheckbox')).toHaveLength(3);
  });

  it('offers Clear while any filter is set, and it removes them all', () => {
    const onClear = vi.fn();
    render({ fields: [field('Priority', 'a'), field('Due')], onClear });
    act(() => clear()!.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe('ListFilterButton', () => {
  it('is one labelled button, the same whatever is set', () => {
    render({ fields: [field('Priority'), field('Due')] });
    expect(button()!.textContent).toBe('Filter');
    render({ fields: [multi('Priority', ['a', 'b']), field('Due', 'a')] });
    expect(button()!.textContent).toBe('Filter');
    expect(button()!.getAttribute('aria-label')).toBe('Filter');
  });

  it('lists every field in its menu, each with what it is filtered to', () => {
    render({
      fields: [multi('Priority', ['a', 'b']), field('Due'), multi('Link', ['a', 'b', 'c'])],
    });
    press(button());
    expect(items('menuitem').map((element) => element.textContent)).toEqual([
      'PriorityAlpha, Beta',
      'Due',
      'LinkAlpha +2',
      'Clear filters',
    ]);
  });

  it('offers "Clear filters" only while a filter is set', () => {
    render({ fields: [field('Priority'), field('Due')] });
    press(button());
    expect(items('menuitem').map((element) => element.textContent)).toEqual(['Priority', 'Due']);
  });
});

describe('a filter that holds several values', () => {
  it('names one value, two side by side, and from three the first and how many more', () => {
    expect(filterSummary(multi('Priority', ['a']))).toEqual({ text: 'Alpha', more: 0 });
    // in the options' order, whatever order they were ticked in
    expect(filterSummary(multi('Priority', ['b', 'a']))).toEqual({ text: 'Alpha, Beta', more: 0 });
    expect(filterSummary(multi('Priority', ['c', 'b', 'a']))).toEqual({ text: 'Alpha', more: 2 });
  });

  it('ticks its values on their own in its submenu, in the options’ order', () => {
    const priority = multi('Priority', ['c', 'a']);
    render({ fields: [priority] });
    openField('Priority');
    // checkbox items, "Any" first
    expect(items('menuitemcheckbox').map((element) => element.textContent)).toEqual([
      'Any',
      'Alpha',
      'Beta',
      'Gamma',
    ]);
    expect(
      items('menuitemcheckbox').map((element) => element.getAttribute('aria-checked')),
    ).toEqual(['false', 'true', 'false', 'true']);
    press(item('menuitemcheckbox', 'Beta'));
    expect(priority.onChange).toHaveBeenLastCalledWith(['a', 'b', 'c']);
    press(item('menuitemcheckbox', 'Gamma'));
    expect(priority.onChange).toHaveBeenLastCalledWith(['a']);
    // ticking leaves the menu open
    expect(items('menuitemcheckbox')).toHaveLength(4);
  });

  it('removes the filter with Any, or by unticking its last value', () => {
    const priority = multi('Priority', ['a']);
    render({ fields: [priority] });
    openField('Priority');
    press(item('menuitemcheckbox', 'Alpha'));
    expect(priority.onChange).toHaveBeenLastCalledWith([]);
    press(item('menuitemcheckbox', 'Any'));
    expect(priority.onChange).toHaveBeenCalledTimes(2);
    expect(priority.onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('a filter that holds one value', () => {
  it('is a choice of one, and picking leaves the menu open', () => {
    const due = field('Due', 'a');
    render({ fields: [due] });
    openField('Due');
    expect(items('menuitemcheckbox')).toEqual([]);
    press(item('menuitemradio', 'Beta'));
    expect(due.onChange).toHaveBeenCalledWith('b');
    expect(items('menuitemradio')).toHaveLength(4);
    press(item('menuitemradio', 'Any'));
    expect(due.onChange).toHaveBeenLastCalledWith(undefined);
  });
});

describe('a chip’s glyphs', () => {
  const glyphs = (chip: Element) => chip.querySelectorAll('[aria-hidden] > span').length;
  const withIcons = (ids: string[]): ListMultiFilterField => ({
    ...multi('Priority', ids),
    options: OPTIONS.map((option) => ({ ...option, icon: Alert })),
  });

  it('draws one per value its words name: two for two, one for "Alpha +2"', () => {
    render({ fields: [withIcons(['a']), { ...withIcons(['a', 'b']), id: 'two' }] });
    expect(chips().map(glyphs)).toEqual([1, 2]);
    render({ fields: [withIcons(['a', 'b', 'c'])] });
    expect(chips().map(glyphs)).toEqual([1]);
  });

  it('draws none for a value whose glyph is the field’s icon, or that has none', () => {
    render({
      fields: [
        { ...multi('Source', ['a']), options: OPTIONS.map((o) => ({ ...o, icon: Circle })) },
        multi('Due', ['a']),
      ],
    });
    expect(chips().map((chip) => chip.querySelector('[aria-hidden] > span'))).toEqual([null, null]);
  });

  it('keeps the button named by its words alone', () => {
    render({ fields: [withIcons(['a', 'b'])] });
    expect(chips()[0]!.querySelector('button')!.textContent).toBe('Priority Alpha, Beta');
  });
});

describe('ListFilterRow', () => {
  const renderRow = (props: Partial<ListFiltersProps> & Pick<ListFiltersProps, 'fields'>) =>
    act(() =>
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(ListFilterRow, { onClear: () => {}, ...props }),
        ),
      ),
    );

  it('draws nothing while no filter is set', () => {
    renderRow({ fields: [field('Priority'), field('Due')] });
    expect(container.innerHTML).toBe('');
  });

  it('draws a chip for each filter that is set, then "+ Filter" and Clear', () => {
    const onClear = vi.fn();
    renderRow({ fields: [multi('Priority', ['a']), field('Due'), field('Link', 'b')], onClear });
    expect(chips().map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Priority filter',
      'Link filter',
    ]);
    const texts = [...container.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(texts).toEqual(['Priority Alpha', '', 'Link Beta', '', 'Filter', 'Clear']);
    act(() => clear()!.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('removes a filter from its chip’s ×', () => {
    const due = field('Due', 'a');
    renderRow({ fields: [due] });
    act(() => container.querySelector<HTMLElement>('[aria-label="Remove Due filter"]')!.click());
    expect(due.onChange).toHaveBeenCalledWith(undefined);
  });
});
