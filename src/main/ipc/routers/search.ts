import { z } from 'zod';
import { search, searchCounts } from '@main/core/search';
import { MAX_PAGE_LIMIT } from '@main/core/shared/pagination';
import {
  SEARCH_LINK_SOURCES,
  SEARCH_LINK_TARGETS,
  type SearchCounts,
  type SearchEntityType,
  type SearchResult,
} from '@common/types';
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
        // for a picker: leave out what links to any of these, or is linked from any of them
        exclude: z
          .object({
            linksTo: z.array(z.enum(SEARCH_LINK_TARGETS)).optional(),
            linkedFrom: z.array(z.enum(SEARCH_LINK_SOURCES)).optional(),
          })
          .optional(),
        // give each repeating event found its meetings of the last week and the next four
        withMeetings: z.boolean().optional(),
      }),
    )
    .query(({ ctx, input }): SearchResult[] => search(ctx.ws.db, input)),
  // How many entries match, of each type, with no limit: ⌘K's type filter counts.
  counts: wsProcedure
    .input(z.object({ query: z.string() }))
    .query(({ ctx, input }): SearchCounts => searchCounts(ctx.ws.db, input.query)),
});
