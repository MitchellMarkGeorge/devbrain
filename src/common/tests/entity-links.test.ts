import { describe, expect, it } from 'vitest';
import {
  entityLinkTokenizer,
  entityUrl,
  formatLinkStart,
  parseEntityUrl,
  parseLinkStart,
} from '../entity-links';
import { parseDateString } from '@common/dates';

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

describe('an event link to an all-day occurrence', () => {
  it('writes its day as the third segment, in basic ISO form, and reads it back as a day', () => {
    expect(entityUrl('event', 'evt_offsite', parseDateString('2026-06-05'))).toBe(
      'devbrain://event/evt_offsite/20260605',
    );
    expect(formatLinkStart(parseDateString('2026-06-05'))).toBe('20260605');
    expect(parseLinkStart('20260605')).toBe('2026-06-05');
  });

  it('reads no day from eight digits that are not a real date', () => {
    for (const segment of ['20260230', '20261301', '20260600', '2026060']) {
      expect(parseLinkStart(segment)).toBeNull();
    }
  });

  it('is tokenized with its day, and a malformed one is an ordinary link', () => {
    expect(entityLinkTokenizer.tokenize('[Offsite](devbrain://event/evt_o/20260605)')).toEqual({
      type: 'entityLink',
      raw: '[Offsite](devbrain://event/evt_o/20260605)',
      label: 'Offsite',
      entityType: 'event',
      id: 'evt_o',
      originalStart: '20260605',
    });
    expect(entityLinkTokenizer.tokenize('[Offsite](devbrain://event/evt_o/20260230)')).toBe(
      undefined,
    );
    expect(entityLinkTokenizer.tokenize('[x](devbrain://note/nte_1/20260605)')).toBe(undefined);
  });
});

describe('a link’s address alone', () => {
  it('names what a link with it would', () => {
    expect(parseEntityUrl('devbrain://task/tsk_1')).toEqual({ type: 'task', id: 'tsk_1' });
    expect(parseEntityUrl('devbrain://event/evt_o/20260605')).toEqual({
      type: 'event',
      id: 'evt_o',
      originalStart: '20260605',
    });
  });

  it('is none for what the tokenizer reads as an ordinary link, or with anything around it', () => {
    for (const url of [
      'devbrain://note/nte_1/20260605',
      'devbrain://event/evt_o/20260230',
      'devbrain://settings/all',
      'devbrain://task/',
      ' devbrain://task/tsk_1',
      'devbrain://task/tsk_1 and more',
      'https://example.com/devbrain://task/tsk_1',
    ]) {
      expect(parseEntityUrl(url)).toBeNull();
    }
  });
});
