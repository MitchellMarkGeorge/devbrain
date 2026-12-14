import { noop } from '@tanstack/react-query';
import type { EventId, NoteId, TaskId } from '@common/ids';
import type { MentionTargetId, OriginalStart } from '@common/types';
import type { RouterContext } from '@renderer/app/router';
import { mentionsQuery } from './mentions';

/**
 * How long a list page's loader waits for its rows. A local read takes a frame or two, so the page
 * usually draws whole on its first frame. A read that lasts longer no longer holds the navigation:
 * the page draws its own header at once and its list shows its loading state (its skeleton, in the
 * shape of its rows) until the rows arrive. Under the router's `defaultPendingMs`, so a list page,
 * or a change of its view, filters or tab, never shows a pending page in place of the page.
 */
export const PAGE_LOAD_WAIT_MS = 100;

/**
 * Waits for a list page's first reads, `PAGE_LOAD_WAIT_MS` at most (see there). Never fails: a read
 * that fails is the list's to show (its error state, with Retry).
 */
export async function primeWithin(reads: Promise<unknown>): Promise<void> {
  await Promise.race([
    reads.catch(noop),
    new Promise((resolve) => setTimeout(resolve, PAGE_LOAD_WAIT_MS)),
  ]);
}

/** What an entity links to, as core's row names it: a task's event or note, a note's event or task. */
export interface Links {
  linkedEventId?: EventId | null;
  linkedEventOriginalStart?: OriginalStart | null;
  linkedNoteId?: NoteId | null;
  linkedTaskId?: TaskId | null;
}

/**
 * Primes what a page's link pill reads (`events.getInstance`, `notes.get`, `tasks.get`), so a task or note
 * page draws with the pill in place on its first frame rather than adding it a moment later. A
 * read that fails doesn't fail the page: the pill loads on its own then, as it would without this.
 */
export async function primeLinks({ queryClient, trpc }: RouterContext, links: Links) {
  const reads: Promise<unknown>[] = [];
  if (links.linkedEventId) {
    const options = trpc.events.getInstance.queryOptions({
      eventId: links.linkedEventId,
      originalStart: links.linkedEventOriginalStart ?? undefined,
    });
    reads.push(queryClient.query({ ...options, staleTime: 'static' }));
  }
  if (links.linkedNoteId) {
    const options = trpc.notes.get.queryOptions({ id: links.linkedNoteId });
    reads.push(queryClient.query({ ...options, staleTime: 'static' }));
  }
  if (links.linkedTaskId) {
    const options = trpc.tasks.get.queryOptions({ id: links.linkedTaskId });
    reads.push(queryClient.query({ ...options, staleTime: 'static' }));
  }
  await Promise.allSettled(reads);
}

/**
 * Primes what mentions an item (`mentions.list`), for its page's "n mentions" pill, so the pill is
 * there on the first frame. Never fails: a failed read leaves the pill to load on its own.
 */
export async function primeMentions({ queryClient }: RouterContext, targetId: MentionTargetId) {
  await queryClient.query({ ...mentionsQuery(targetId), staleTime: 'static' }).catch(() => {});
}
