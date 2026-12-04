import { isId } from '@common/ids';
import { entityLinkTokenizer, parseLinkStart, type EntityLinkToken } from '@common/entity-links';
import type { InstanceStart, MentionTargetId } from '@common/types';
import { instanceStartKey } from '@common/instance-starts';
import { Marked, type Token, type TokenizerExtension } from 'marked';

/**
 * Markdown read as the editor reads it, as far as links go: GitHub-flavoured markdown, with the
 * editor's own entity-link tokenizer. The editor's other tokenizers (callouts, `<details>`, raw
 * HTML) aren't plugged in: they decide how a block is drawn, not whether a link in it is code.
 */
const marked = new Marked({ gfm: true });
const extension: TokenizerExtension = {
  name: entityLinkTokenizer.name,
  level: entityLinkTokenizer.level,
  start: entityLinkTokenizer.start,
  tokenizer: (src) => entityLinkTokenizer.tokenize(src),
};
marked.use({ extensions: [extension] });

/**
 * A `devbrain://` link as written: the item it names, and for an event link with a third segment,
 * the original start of the occurrence it names (null for none). Not yet normalized: a link may
 * name an override by its own id (MentionService normalizes it).
 */
export interface MentionLink {
  targetId: MentionTargetId;
  originalStart: InstanceStart | null;
}

// the entity links read in `tokens`, in order, as marked reads them: none in code or raw HTML
function linksIn(tokens: Token[]): EntityLinkToken[] {
  const found: EntityLinkToken[] = [];
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'entityLink') found.push(token as unknown as EntityLinkToken);
  });
  return found;
}

/**
 * The items `markdown` mentions through `devbrain://` links, each once (an event and an
 * occurrence of it count apart), in the order of their first mention. A link in code (a block, a
 * span) or in raw HTML is text, as the editor shows it: `marked` reads no links there, so it isn't
 * a mention. Nor is a link whose id doesn't have its type's shape.
 */
export function extractMentions(markdown: string): MentionLink[] {
  const found = new Map<string, MentionLink>();
  for (const link of linksIn(marked.lexer(markdown))) {
    if (!isId(link.entityType, link.id)) continue;
    const originalStart = link.originalStart ? parseLinkStart(link.originalStart) : null;
    const key = `${link.id}/${originalStart ? instanceStartKey(originalStart) : ''}`;
    if (!found.has(key)) found.set(key, { targetId: link.id as MentionTargetId, originalStart });
  }
  return [...found.values()];
}
