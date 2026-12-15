// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider, queryOptions } from '@tanstack/react-query';
import type { Page } from '@common/types';
import { useGroupedPages, type GroupedPages } from '@renderer/shared/hooks/use-grouped-pages';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// each group's items, read two to a page
const DATA: Record<string, string[]> = {
  a: ['a1', 'a2', 'a3', 'a4', 'a5'],
  b: ['b1'],
  c: ['c1', 'c2'],
};
const PAGE_SIZE = 2;

describe('useGroupedPages', () => {
  let container: HTMLDivElement;
  let root: Root;
  let renders: GroupedPages<string>[];
  // the reads made, as `group:pages`
  let reads: string[];
  // a read waits for this when set
  let gate: Promise<void> | null;

  const groupQuery = (id: string) => (pages: number) =>
    queryOptions({
      queryKey: ['group', id, { pages }],
      queryFn: async (): Promise<Page<string>> => {
        reads.push(`${id}:${pages}`);
        if (gate) await gate;
        const items = DATA[id].slice(0, pages * PAGE_SIZE);
        return { items, nextCursor: items.length < DATA[id].length ? 'more' : null };
      },
    });

  function mount(primed?: number) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Probe() {
      renders.push(
        useGroupedPages(
          ['a', 'b', 'c'].map((id) => ({ id, query: groupQuery(id) })),
          primed === undefined ? {} : { primed },
        ),
      );
      return null;
    }
    act(() => root.render(createElement(QueryClientProvider, { client }, createElement(Probe))));
  }

  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    renders = [];
    reads = [];
    gate = null;
  });
  afterEach(() => act(() => root.unmount()));

  const latest = () => renders.at(-1)!;
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  // settles until `check` holds (a second at most)
  async function until(check: () => boolean) {
    for (let i = 0; i < 100 && !check(); i++) await settle();
    expect(check()).toBe(true);
  }

  it('runs every group at once without `primed`, and says when they have loaded', async () => {
    mount();
    expect(latest().priming).toBe(true);
    await until(() => !latest().priming);
    expect(reads.sort()).toEqual(['a:1', 'b:1', 'c:1']);
    expect(latest().groups.a).toMatchObject({ items: ['a1', 'a2'], hasNextPage: true });
    expect(latest().groups.b).toMatchObject({ items: ['b1'], hasNextPage: false });
  });

  it('with `primed`, runs the first groups at once and each further one once it is seen', async () => {
    mount(2);
    await until(() => !latest().priming);
    expect(reads.sort()).toEqual(['a:1', 'b:1']);
    expect(latest().groups.c).toMatchObject({ seen: false, items: [] });
    act(() => latest().onSeen('c'));
    await until(() => !latest().groups.c.pending);
    expect(reads).toContain('c:1');
    expect(latest().groups.c).toMatchObject({ seen: true, items: ['c1', 'c2'] });
  });

  it('reads one page more on "Show more", keeping what it showed on screen meanwhile', async () => {
    mount();
    await until(() => !latest().priming);
    let release!: () => void;
    gate = new Promise((resolve) => (release = resolve));
    act(() => latest().showMore('a'));
    await until(() => reads.includes('a:2'));
    expect(latest().groups.a).toMatchObject({ items: ['a1', 'a2'], loadingMore: true });
    release();
    gate = null;
    await until(() => !latest().groups.a.loadingMore);
    expect(latest().groups.a).toMatchObject({
      items: ['a1', 'a2', 'a3', 'a4'],
      loadingMore: false,
      hasNextPage: true,
    });
  });

  it('reads every group again on retry', async () => {
    mount();
    await until(() => !latest().priming);
    reads = [];
    act(() => latest().retry());
    await until(() => reads.length === 3);
    expect(reads.sort()).toEqual(['a:1', 'b:1', 'c:1']);
  });
});
