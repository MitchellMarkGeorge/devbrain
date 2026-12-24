import { z } from 'zod';
import { MAX_PAGE_LIMIT } from '@main/core/shared/pagination';
import type { SearchCounts, SearchEntityType, SearchResult } from '@common/types';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';

// Full-text search over tasks, projects, notes and events.

const ENTITY_TYPES = [
  'task',
  'project',
  'note',
  'event',
] as const satisfies readonly SearchEntityType[];

export const searchRouter = t.router({
  // The matches, best first. A result's `title` and `body` are HTML, the only HTML core returns:
  // escaped text with each match in <b>…</b> (docs/security/untrusted-content.md).
  search: wsProcedure
    .input(
      z.object({
        query: z.string(),
        // every type when empty
        entityType: z.array(z.enum(ENTITY_TYPES)).default([]),
        limit: z.number().int().positive().max(MAX_PAGE_LIMIT).optional(),
        // for a picker, and never ⌘K: leave out the tasks and single events that have a note, or the
        // notes and tasks that link to something, before the limit
        withoutNote: z.boolean().optional(),
        unlinked: z.boolean().optional(),
      }),
    )
    .query(({ ctx, input }): SearchResult[] => ctx.workspace.search.search(input)),
  // How many entries match, of each type, with no limit: ⌘K's type filter counts.
  counts: wsProcedure
    .input(z.object({ query: z.string() }))
    .query(({ ctx, input }): SearchCounts => ctx.workspace.search.counts(input.query)),
});
