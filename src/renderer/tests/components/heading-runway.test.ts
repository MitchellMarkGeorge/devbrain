import { describe, expect, it } from 'vitest';
import type { VirtualItem } from '@tanstack/react-virtual';
import { headingRunway } from '@renderer/components/lib/virtual';

// Two groups: a 30px heading over four 40px rows, then a 40px heading over two
const HEADINGS = [0, 5];
const SIZES = [30, 40, 40, 40, 40, 40, 40, 40];
const all: VirtualItem[] = SIZES.map((size, index) => {
  const start = SIZES.slice(0, index).reduce((sum, each) => sum + each, 0);
  return { index, key: index, lane: 0, size, start, end: start + size };
});
const drawn = (...indexes: number[]) => indexes.map((index) => all[index]);

describe('headingRunway', () => {
  it("reaches the next group's heading, drawn or not", () => {
    expect(headingRunway(drawn(0, 1, 2, 3, 4, 5), 0, HEADINGS, all)).toBe(160);
    expect(headingRunway(drawn(0, 1), 0, HEADINGS, all)).toBe(160);
  });

  it('starts at the first drawn row for a heading kept from further up', () => {
    expect(headingRunway(drawn(0, 3, 4, 5), 0, HEADINGS, all)).toBe(80);
  });

  it("reaches the list's end for the last group", () => {
    expect(headingRunway(drawn(4, 5, 6), 1, HEADINGS, all)).toBe(80);
  });

  it('is nothing for a collapsed group', () => {
    expect(headingRunway(drawn(0, 1), 0, [0, 1], all)).toBe(0);
    expect(headingRunway(drawn(7), 0, [7], all)).toBe(0);
  });
});
