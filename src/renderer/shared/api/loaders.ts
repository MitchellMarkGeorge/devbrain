import type { EventId, NoteId, TaskId } from '@common/ids';
import type { MentionTargetId, InstanceStart } from '@common/types';
import type { RouterContext } from '@renderer/app/router';
import { mentionsQuery } from './mentions';

/** What an entity links to, as core's row names it: a task's event or note, a note's event or task. */
export interface Links {
  linkedEventId?: EventId | null;
  linkedEventOriginalStart?: InstanceStart | null;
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
