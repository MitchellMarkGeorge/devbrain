import { isId, type EventId } from '@common/ids';
import {
  entityLinkTokenizer,
  entityUrl,
  parseLinkStart,
  type EntityLinkToken,
} from '@common/entity-links';
import type { MentionTargetId } from '@common/types';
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
  originalStart: Date | null;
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
    const key = `${link.id}/${originalStart?.getTime() ?? ''}`;
    if (!found.has(key)) found.set(key, { targetId: link.id as MentionTargetId, originalStart });
  }
  return [...found.values()];
}

/**
 * An occurrence a write moved (docs/calendar/occurrence-links.md, "Keeping mentions on their
 * occurrence"): the event links that named it, `from` or one of the `aliases` (an override's own
 * id, which a link written before step 7 may hold), now name `to` (its series and start, or a
 * one-off alone).
 */
export interface EventLinkMove {
  from: { eventId: EventId; originalStart: Date };
  aliases: EventId[];
  to: { eventId: EventId; originalStart: Date | null };
}

// whether an event link, as written, names what `move` moved
function names(move: EventLinkMove, link: EntityLinkToken): boolean {
  if (link.entityType !== 'event') return false;
  if (move.aliases.includes(link.id as EventId)) return true;
  const start = link.originalStart ? parseLinkStart(link.originalStart) : null;
  return link.id === move.from.eventId && start?.getTime() === move.from.originalStart.getTime();
}

/**
 * `markdown` with its event links to what `moves` moved rewritten to name where it went, each
 * keeping its label as written. The moves apply in order, as the write made them (a series' starts
 * shifted in place move the latest first, so no link moves twice). Only links are rewritten, never
 * code: a link's text is replaced within its top-level block, and a block where the same text is
 * also code (so which is the link can't be told from the text) is left as it was. Everything else
 * is kept byte for byte.
 */
export function rewriteEventLinks(markdown: string, moves: EventLinkMove[]): string {
  return moves.reduce(rewriteOne, markdown);
}

function rewriteOne(markdown: string, move: EventLinkMove): string {
  const blocks = marked.lexer(markdown);
  // marked's top-level tokens are the text, in order; where they aren't, nothing is rewritten
  if (blocks.map((block) => block.raw).join('') !== markdown) return markdown;
  const url = entityUrl('event', move.to.eventId, move.to.originalStart);
  return blocks
    .map((block) => {
      const counts = new Map<string, number>();
      for (const link of linksIn([block])) {
        if (names(move, link)) counts.set(link.raw, (counts.get(link.raw) ?? 0) + 1);
      }
      let raw = block.raw;
      for (const [from, count] of counts) {
        // the same text in code too: the links can't be told apart from it by their text
        if (raw.split(from).length - 1 !== count) continue;
        // the label as it was written, escapes and all
        const label = from.slice(0, from.lastIndexOf('](') + 2);
        raw = raw.split(from).join(`${label}${url})`);
      }
      return raw;
    })
    .join('');
}
