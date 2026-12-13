import { describe, expect, it } from 'vitest';
import { wordCount, wordsLabel } from '@renderer/features/notes/lib/words';

describe('wordCount', () => {
  it('counts the words, not the Markdown’s marks', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('# Decision\n\n- Use **S256**, not `plain`.')).toBe(5);
    expect(wordCount('| a | b |\n|---|---|\n| one | two |')).toBe(4);
  });

  it('counts a link’s text and not its target, and a URL as one word', () => {
    expect(wordCount('See [the RFC](https://example.com/rfc7636) now')).toBe(4);
    expect(wordCount('https://example.com/a/b?c=d')).toBe(1);
  });

  it('keeps a contraction or a version as one word', () => {
    expect(wordCount("Don't ship v1.2 yet")).toBe(4);
  });
});

describe('wordsLabel', () => {
  it('says how many', () => {
    expect(wordsLabel(1)).toBe('1 word');
    expect(wordsLabel(214)).toBe('214 words');
  });
});
