import { describe, it, expect } from 'vitest';
import { extractMentions, rewriteEventLinks, type EventLinkMove } from '../../mentions/extract';
import type { EventId } from '@common/ids';

const task = (label: string, id = 'tsk_1') => `[${label}](devbrain://task/${id})`;
// the targets' ids, for the tests that need no start
const ids = (markdown: string) => extractMentions(markdown).map((link) => link.targetId);

describe('extractMentions', () => {
  it('finds each linked item once, in the order first mentioned', () => {
    const md = [
      `See ${task('PKCE')} and [ADR](devbrain://note/nte_1).`,
      `Then ${task('PKCE again')}, in [Auth](devbrain://project/prj_1) for [Review](devbrain://event/evt_1).`,
    ].join('\n');
    expect(ids(md)).toEqual(['tsk_1', 'nte_1', 'prj_1', 'evt_1']);
  });

  it('finds links in every block that holds text: headings, quotes, to-dos, table cells', () => {
    const md = [
      `## ${task('heading', 'tsk_1')}`,
      '',
      `> ${task('quote', 'tsk_2')}`,
      '',
      `- [ ] ${task('to-do', 'tsk_3')}`,
      '',
      '| Task | Why |',
      '| --- | --- |',
      `| ${task('cell', 'tsk_4')} | **${task('bold', 'tsk_5')}** |`,
      '',
      `A label with \\[brackets\\]: [Design \\[review\\]](devbrain://event/evt_1)`,
    ].join('\n');
    expect(ids(md)).toEqual(['tsk_1', 'tsk_2', 'tsk_3', 'tsk_4', 'tsk_5', 'evt_1']);
  });

  it('leaves out links in code blocks and code spans', () => {
    const md = [
      '```ts',
      task('in a fence', 'tsk_2'),
      '```',
      '~~~',
      task('in a tilde fence', 'tsk_3'),
      '~~~',
      `\`${task('in a span', 'tsk_4')}\` but ${task('this one')}`,
    ].join('\n');
    expect(ids(md)).toEqual(['tsk_1']);
  });

  it('leaves out links in code wherever the code is: a list item, a quote, indented', () => {
    const md = [
      '- item',
      '  ```',
      `  ${task('fence in a list item', 'tsk_2')}`,
      '  ```',
      '',
      '> ```',
      `> ${task('fence in a quote', 'tsk_3')}`,
      '> ```',
      '',
      `    ${task('indented code', 'tsk_4')}`,
      '',
      `Text ${task('this one')}`,
    ].join('\n');
    expect(ids(md)).toEqual(['tsk_1']);
  });

  it('ends a fence only at one of the same character at least as long', () => {
    const md = ['````', '```', task('still code', 'tsk_2'), '````', task('after')].join('\n');
    expect(ids(md)).toEqual(['tsk_1']);
  });

  it('leaves out links in raw HTML, but reads a <details> body as the markdown it is', () => {
    const md = [
      `<div>${task('in HTML', 'tsk_2')}</div>`,
      '',
      '<details>',
      '<summary>Steps</summary>',
      '',
      `Then ${task('in the body')}`,
      '',
      '</details>',
    ].join('\n');
    expect(ids(md)).toEqual(['tsk_1']);
  });

  it('leaves out a link whose id is not of its type', () => {
    expect(ids(`[x](devbrain://task/prj_1) and [y](devbrain://task/tsk)`)).toEqual([]);
  });

  it('finds nothing in text without links', () => {
    expect(ids('')).toEqual([]);
    expect(ids('[a link](https://example.com) and plain text')).toEqual([]);
  });
});

describe('extractMentions with occurrences', () => {
  const at = new Date('2026-06-16T14:30:00Z');

  it('reads the start of an event link naming an occurrence, apart from its series', () => {
    const md = [
      '[1:1](devbrain://event/evt_1on1/20260616T143000Z)',
      '[1:1](devbrain://event/evt_1on1)',
      '[1:1 again](devbrain://event/evt_1on1/20260616T143000Z)',
    ].join(' ');
    expect(extractMentions(md)).toEqual([
      { targetId: 'evt_1on1', originalStart: at },
      { targetId: 'evt_1on1', originalStart: null },
    ]);
  });

  it('reads a malformed start as no mention: the link is an ordinary one', () => {
    expect(extractMentions('[1:1](devbrain://event/evt_1on1/20261316T143000Z)')).toEqual([]);
  });
});

describe('rewriteEventLinks', () => {
  const at = new Date('2026-06-16T14:30:00Z');
  const move: EventLinkMove = {
    from: { eventId: 'evt_a' as EventId, originalStart: at },
    aliases: ['evt_row' as EventId],
    to: { eventId: 'evt_b' as EventId, originalStart: new Date('2026-06-17T09:00:00Z') },
  };

  it('rewrites the links to what moved, keeping their labels as written and the rest', () => {
    const md = [
      '# Agenda',
      '',
      '- [Design \\[review\\]](devbrain://event/evt_a/20260616T143000Z) *notes*',
      '- [Series](devbrain://event/evt_a) stays',
      '- [Old row](devbrain://event/evt_row) moves',
      '- [Other day](devbrain://event/evt_a/20260623T143000Z) stays',
      '',
    ].join('\n');
    expect(rewriteEventLinks(md, [move])).toBe(
      [
        '# Agenda',
        '',
        '- [Design \\[review\\]](devbrain://event/evt_b/20260617T090000Z) *notes*',
        '- [Series](devbrain://event/evt_a) stays',
        '- [Old row](devbrain://event/evt_b/20260617T090000Z) moves',
        '- [Other day](devbrain://event/evt_a/20260623T143000Z) stays',
        '',
      ].join('\n'),
    );
  });

  it('writes a one-off without a start', () => {
    const toOneOff = { ...move, to: { eventId: 'evt_b' as EventId, originalStart: null } };
    expect(rewriteEventLinks('[x](devbrain://event/evt_a/20260616T143000Z)', [toOneOff])).toBe(
      '[x](devbrain://event/evt_b)',
    );
  });

  it('never rewrites code, and leaves a block where the same text is a link and code', () => {
    const link = '[x](devbrain://event/evt_a/20260616T143000Z)';
    const md = ['```', link, '```', '', `\`${link}\` and ${link}`, '', `Only ${link}`].join('\n');
    expect(rewriteEventLinks(md, [move])).toBe(
      [
        '```',
        link,
        '```',
        '',
        `\`${link}\` and ${link}`,
        '',
        'Only [x](devbrain://event/evt_b/20260617T090000Z)',
      ].join('\n'),
    );
  });

  it('applies moves in order, so a series shifted in place moves each link once', () => {
    const day = (d: number) => new Date(Date.UTC(2026, 5, d, 9));
    const shift = (from: number, to: number): EventLinkMove => ({
      from: { eventId: 'evt_a' as EventId, originalStart: day(from) },
      aliases: [],
      to: { eventId: 'evt_a' as EventId, originalStart: day(to) },
    });
    const md =
      '[1](devbrain://event/evt_a/20260601T090000Z) [2](devbrain://event/evt_a/20260602T090000Z)';
    // the latest first, as shiftRefs moves them
    expect(rewriteEventLinks(md, [shift(2, 3), shift(1, 2)])).toBe(
      '[1](devbrain://event/evt_a/20260602T090000Z) [2](devbrain://event/evt_a/20260603T090000Z)',
    );
  });

  it('leaves text without what moved byte for byte', () => {
    const md = 'Some *text*\r\n\r\n[x](devbrain://event/evt_c)  \n';
    expect(rewriteEventLinks(md, [move])).toBe(md);
  });
});
