import { describe, expect, it } from 'vitest';
import type { VirtualItem } from '@tanstack/react-virtual';
import { drawnGroups } from '@renderer/components/lib/virtual';

const item = (index: number): VirtualItem => ({
  index,
  key: index,
  lane: 0,
  size: 40,
  start: index * 40,
  end: index * 40 + 40,
});
const indexes = (groups: VirtualItem[][]) => groups.map((group) => group.map((each) => each.index));

describe('drawnGroups', () => {
  const isHeading = (index: number) => index === 0 || index === 5;

  it('starts a group at each heading', () => {
    expect(indexes(drawnGroups([0, 1, 2, 5, 6].map(item), isHeading))).toEqual([
      [0, 1, 2],
      [5, 6],
    ]);
  });

  it('keeps a heading from further up with the rows drawn under it', () => {
    expect(indexes(drawnGroups([0, 3, 4, 5].map(item), isHeading))).toEqual([[0, 3, 4], [5]]);
  });

  it('gives the rows of a list with no headings as one run', () => {
    expect(indexes(drawnGroups([2, 3, 4].map(item), () => false))).toEqual([[2, 3, 4]]);
    expect(drawnGroups([], isHeading)).toEqual([]);
  });
});
