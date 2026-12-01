import { describe, it, expect } from 'vitest';
import { extractMentions } from '../../mentions/extract';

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
