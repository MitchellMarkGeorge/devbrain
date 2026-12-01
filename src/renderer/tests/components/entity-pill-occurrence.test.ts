import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EntityPill } from '@renderer/components/entities/EntityPill';
import { createFormat } from '@renderer/components/lib/format';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// An event pill names the instance its link is for (docs/calendar/occurrence-links.md): an occurrence of
// a series adds its day, and an event no longer on the calendar is dimmed and says "Cancelled".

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

const pill = () => container.querySelector<HTMLElement>('[data-entity="event"]')!;
const render = (entity: Parameters<typeof EntityPill>[0]['entity']) =>
  act(() => root.render(createElement(EntityPill, { entity })));
// the day as the pill formats it, this year or not
const day = (at: Date) => createFormat(new Date()).formatDate(at);

describe('an event pill', () => {
  const jun16 = new Date(2026, 5, 16, 10, 30);

  it('is the title alone for a one-off', () => {
    render({ type: 'event', title: 'Design review', color: 'indigo' });
    expect(pill().textContent).toBe('Design review');
    expect(pill().dataset.cancelled).toBeUndefined();
  });

  it('names one occurrence of a series by its day', () => {
    render({
      type: 'event',
      title: 'Mitchell / Jesse 1:1',
      color: 'green',
      startAt: jun16,
      originalStart: jun16,
    });
    expect(pill().textContent).toBe(`Mitchell / Jesse 1:1${day(jun16)}`);
    expect(pill().textContent).not.toContain('·');
    expect(pill().getAttribute('aria-label')).toBe(`Mitchell / Jesse 1:1, ${day(jun16)}`);
  });

  it('is dimmed and struck through once cancelled, and says so to a screen reader', () => {
    render({
      type: 'event',
      title: 'Mitchell / Jesse 1:1',
      color: 'green',
      startAt: jun16,
      originalStart: jun16,
      cancelled: true,
    });
    expect(pill().textContent).toBe(`Mitchell / Jesse 1:1${day(jun16)}`);
    expect(pill().dataset.cancelled).toBe('true');
    expect(pill().getAttribute('aria-label')).toBe(
      `Mitchell / Jesse 1:1, ${day(jun16)}, cancelled`,
    );
    render({ type: 'event', title: 'Offsite', color: null, cancelled: true });
    expect(pill().textContent).toBe('Offsite');
    expect(pill().getAttribute('aria-label')).toBe('Offsite, cancelled');
  });

  it('is dimmed but not struck through for a meeting its series no longer has, and says so to a screen reader', () => {
    render({
      type: 'event',
      title: 'Mitchell / Jesse 1:1',
      color: 'green',
      startAt: jun16,
      originalStart: jun16,
      cancelled: true,
      notInSeries: true,
    });
    expect(pill().textContent).toBe(`Mitchell / Jesse 1:1${day(jun16)}`);
    expect(pill().dataset.cancelled).toBe('true');
    expect(pill().dataset.unscheduled).toBe('true');
    expect(pill().getAttribute('aria-label')).toBe(
      `Mitchell / Jesse 1:1, ${day(jun16)}, unscheduled`,
    );
  });
});
