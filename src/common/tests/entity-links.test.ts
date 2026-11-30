import { describe, expect, it } from 'vitest';
import {
  entityLinkTokenizer,
  entityUrl,
  formatLinkStart,
  parseLinkStart,
} from '../entity-links';

describe('an event link naming an occurrence', () => {
  const start = new Date('2026-06-16T14:30:00Z');

  it('writes the original start as a third segment, in basic ISO form', () => {
    expect(entityUrl('event', 'evt_1on1', start)).toBe(
      'devbrain://event/evt_1on1/20260616T143000Z',
    );
    expect(entityUrl('event', 'evt_1on1')).toBe('devbrain://event/evt_1on1');
    expect(entityUrl('event', 'evt_1on1', null)).toBe('devbrain://event/evt_1on1');
    // only an event's link takes one
    expect(entityUrl('task', 'tsk_1', start)).toBe('devbrain://task/tsk_1');
  });

  it('reads back the start it writes, to the second', () => {
    expect(formatLinkStart(start)).toBe('20260616T143000Z');
    expect(parseLinkStart('20260616T143000Z')).toEqual(start);
    expect(formatLinkStart(new Date('2026-06-16T14:30:00.250Z'))).toBe('20260616T143000Z');
  });

  it('reads no instant from a segment of another form, or out of range', () => {
    for (const segment of [
      '2026-06-16T14:30:00Z',
      '20260616T1430Z',
      '20260616T143000',
      '20261316T143000Z',
      '20260631T143000Z',
      '20260616T246000Z',
    ]) {
      expect(parseLinkStart(segment)).toBeNull();
    }
  });

  it('is tokenized with its start, and without one as before', () => {
    expect(
      entityLinkTokenizer.tokenize('[1:1](devbrain://event/evt_1on1/20260616T143000Z) after'),
    ).toEqual({
      type: 'entityLink',
      raw: '[1:1](devbrain://event/evt_1on1/20260616T143000Z)',
      label: '1:1',
      entityType: 'event',
      id: 'evt_1on1',
      originalStart: '20260616T143000Z',
    });
    expect(entityLinkTokenizer.tokenize('[1:1](devbrain://event/evt_1on1)')).toEqual({
      type: 'entityLink',
      raw: '[1:1](devbrain://event/evt_1on1)',
      label: '1:1',
      entityType: 'event',
      id: 'evt_1on1',
    });
  });

  it('leaves a malformed start, or a start on another type, to be an ordinary link', () => {
    expect(entityLinkTokenizer.tokenize('[1:1](devbrain://event/evt_1/20261316T143000Z)')).toBe(
      undefined,
    );
    expect(entityLinkTokenizer.tokenize('[1:1](devbrain://event/evt_1/2026)')).toBe(undefined);
    expect(entityLinkTokenizer.tokenize('[x](devbrain://task/tsk_1/20260616T143000Z)')).toBe(
      undefined,
    );
  });
});
