import { z } from 'zod';
import { originalStartSchema } from '@common/original-starts';
import type { Mention } from '@common/types';
import { listMentions } from '@main/core/mentions';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId } from '../zod';

// What mentions a task, project, note or event: the items whose text links to it (core/mentions).

// an event's occurrence: its series and original start (an override may be named by its own id)
const zTargetInput = z.object({
  targetId: z.union([zId('task'), zId('project'), zId('note'), zId('event')]),
  originalStart: originalStartSchema.optional(),
});

export const mentionsRouter = t.router({
  // the items that mention it, most recently changed first; trashed ones left out. For an
  // occurrence, what mentions it and what mentions its series
  list: wsProcedure
    .input(zTargetInput)
    .query(({ ctx, input }): Mention[] =>
      listMentions(ctx.ws.db, input.targetId, input.originalStart),
    ),
});
