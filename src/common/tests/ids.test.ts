import { describe, expect, it } from 'vitest';
import { generateId, isId } from '@common/ids';

describe('isId', () => {
  it('accepts a generated id, and a short one of letters, digits, - and _', () => {
    expect(isId('task', generateId('task'))).toBe(true);
    expect(isId('workspace', 'wsp_test001')).toBe(true);
    expect(isId('task', 'tsk_a-b_c')).toBe(true);
  });

  it("refuses another type's prefix, a bare prefix and a value that is no string", () => {
    expect(isId('task', generateId('note'))).toBe(false);
    expect(isId('task', 'tsk_')).toBe(false);
    expect(isId('task', 42)).toBe(false);
  });

  // a workspace's folder and a note's file are named by their id
  it.each(['wsp_x/../../outside', 'wsp_..', 'wsp_a\\b', 'wsp_a.b', 'wsp_a b', 'wsp_a\u0000'])(
    'refuses %j, which could name a path',
    (value) => {
      expect(isId('workspace', value)).toBe(false);
    },
  );
});
