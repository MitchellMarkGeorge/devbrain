import type { EventId, NoteId, TaskId } from '@common/ids';
import type { MentionTargetId, OriginalStart } from '@common/types';
import type { WorkspaceContext } from '@renderer/app/router';
import { mentionsQuery } from './mentions';

/**
 * How long a page's loader waits for its reads: the page's own and its sheet's. A local read takes
 * a frame or two, so a page usually draws whole on its first frame. One that lasts longer no longer
 * holds the navigation back: the page draws itself, and whatever hasn't arrived shows its own
 * loading state (its skeleton, in the shape of what it stands for) until it does. Every page's
 * loader waits this long at most (`loadPage`), so the router never shows a pending page.
 */
export const PAGE_LOAD_WAIT_MS = 100;

/**
 * Every page's loader: starts its reads (the page's, and its sheet's with `primeSheet`) and waits
 * for them `PAGE_LOAD_WAIT_MS` at most (see there). Never fails: a read that fails, or an item that
 * is gone, is the page's to show (its error state with Retry, its not-found).
 */
export async function loadPage(...reads: Promise<unknown>[]): Promise<void> {
  await Promise.race([
    Promise.allSettled(reads),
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
export async function primeLinks({ queryClient, trpc }: WorkspaceContext, links: Links) {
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
export async function primeMentions(context: WorkspaceContext, targetId: MentionTargetId) {
  const { queryClient } = context;
  await queryClient
    .query({ ...mentionsQuery(context, targetId), staleTime: 'static' })
    .catch(() => {});
}
