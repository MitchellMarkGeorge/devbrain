/**
 * How many words a note's Markdown holds, as its page says under the title ("214 words"): the
 * runs of letters or digits once the Markdown's own marks (`#`, `*`, `` ` ``, link targets, table
 * pipes) are set aside. An estimate, as every editor's count is.
 */
export function wordCount(markdown: string): number {
  const text = markdown
    // a link or image: its text counts, its target doesn't
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    // a bare URL is one word
    .replace(/https?:\/\/\S+/g, 'url');
  return text.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** "214 words", "1 word". */
export function wordsLabel(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'}`;
}
