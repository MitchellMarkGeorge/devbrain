import { describe, expect, it } from 'vitest';
import type { SearchEntityType, SearchResult } from '@common/types';
import {
  groupResults,
  isSearchHtml,
  occurrenceOfResult,
  nextFilter,
  PER_GROUP,
  withAll,
} from '@renderer/features/search/lib/results';

const result = (entityType: SearchEntityType, n: number): SearchResult =>
  ({
    entityType,
    entity: { id: `${entityType}_${n}` },
    title: `${entityType} ${n}`,
    body: '',
    key: null,
    rank: -n,
  }) as unknown as SearchResult;

const RESULTS = [
  result('event', 1),
  result('task', 1),
  result('note', 1),
  ...Array.from({ length: 7 }, (_, i) => result('task', i + 2)),
];

describe('withAll', () => {
  it("adds every type's count up as All's", () => {
    expect(withAll({ task: 300, note: 2, project: 0, event: 5 })).toEqual({
      all: 307,
      task: 300,
      note: 2,
      project: 0,
      event: 5,
    });
  });
});

describe('groupResults', () => {
  it('lists the types with matches in order for All, PER_GROUP of each, with full counts', () => {
    const groups = groupResults(RESULTS, 'all');
    expect(groups.map(({ label, count }) => [label, count])).toEqual([
      ['Tasks', 8],
      ['Notes', 1],
      ['Events', 1],
    ]);
    expect(groups[0].results).toHaveLength(PER_GROUP);
    // best first, as search returned them
    expect(groups[0].results[0].entity.id).toBe('task_1');
  });

  it("counts each group with search.counts' figure when given one", () => {
    const groups = groupResults(RESULTS, 'all', { task: 300, note: 2, project: 0, event: 1 });
    expect(groups.map(({ label, count }) => [label, count])).toEqual([
      ['Tasks', 300],
      ['Notes', 2],
      ['Events', 1],
    ]);
  });

  it("lists every match of one type under that type's filter", () => {
    const groups = groupResults(RESULTS, 'task');
    expect(groups).toHaveLength(1);
    expect(groups[0].results).toHaveLength(8);
  });

  it('gives no group for a type without matches', () => {
    expect(groupResults(RESULTS, 'project')).toEqual([]);
  });
});

describe('nextFilter', () => {
  it('steps through the filters and wraps round', () => {
    expect(nextFilter('all', 1)).toBe('task');
    expect(nextFilter('event', 1)).toBe('all');
    expect(nextFilter('all', -1)).toBe('event');
    expect(nextFilter('note', -1)).toBe('task');
  });
});

describe('isSearchHtml', () => {
  it("accepts core's escaped text with <b> around matches", () => {
    expect(isSearchHtml('Fix &lt;img&gt; &amp; &quot;co&quot; &#39;s <b>pkce</b>')).toBe(true);
    expect(isSearchHtml('')).toBe(true);
  });

  it('refuses any other markup, and a raw ampersand', () => {
    for (const html of [
      '<img src=x onerror=alert(1)>',
      '<b onclick="x">pkce</b>',
      '<B>pkce</B>',
      '<script>alert(1)</script>',
      'a & b',
      '&nbsp;',
      'a > b',
    ]) {
      expect(isSearchHtml(html), html).toBe(false);
    }
  });
});

describe('occurrenceOfResult', () => {
  const formatDate = (date: Date) => `day ${date.getUTCDate()}`;
  const jun16 = new Date('2026-06-16T14:30:00Z');
  const eventLink = (originalStart: Date | null) => ({
    type: 'event' as const,
    id: 'evt_1on1',
    title: '1:1',
    startAt: jun16,
    color: null,
    originalStart,
    cancelled: false,
  });
  const found = (entityType: 'note' | 'task' | 'event', link: unknown) =>
    ({ entityType, entity: { id: 'x', title: 'x', link }, title: 'x', body: '' }) as never;

  it("names a note's or task's meeting with its day", () => {
    expect(occurrenceOfResult(found('note', eventLink(jun16)), formatDate)).toEqual({
      title: '1:1',
      day: 'day 16',
      color: null,
    });
    expect(occurrenceOfResult(found('task', eventLink(jun16)), formatDate)).toEqual({
      title: '1:1',
      day: 'day 16',
      color: null,
    });
  });

  it('names nothing for a one-off, another kind of link, no link, or an event', () => {
    expect(occurrenceOfResult(found('note', eventLink(null)), formatDate)).toBeUndefined();
    expect(
      occurrenceOfResult(found('task', { type: 'note', id: 'nte_1', title: 'n' }), formatDate),
    ).toBeUndefined();
    expect(occurrenceOfResult(found('note', null), formatDate)).toBeUndefined();
    expect(occurrenceOfResult(found('event', eventLink(jun16)), formatDate)).toBeUndefined();
  });
});
