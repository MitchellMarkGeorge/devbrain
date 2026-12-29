import { z } from 'zod';
import { listCalendars, setCalendarSelected, setCalendarVisible } from '@main/core/calendars';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId } from '../zod';

// The calendars events belong to, local and synced.

export const calendarsRouter = t.router({
  list: wsProcedure.query(({ ctx }) => listCalendars(ctx.ws.db)),

  // shows or hides a calendar's events in the calendar view
  setVisible: wsProcedure
    .input(z.object({ id: zId('calendar'), visible: z.boolean() }))
    .mutation(({ ctx, input }) => setCalendarVisible(ctx.ws, input.id, input.visible)),

  // Whether a synced calendar syncs (a local one is refused with invalid_input). Core then syncs
  // its source, bringing the calendar's events in or removing them; that run goes on after the
  // response, and reaches the renderer as `db.changes`.
  setSelected: wsProcedure
    .input(z.object({ id: zId('calendar'), selected: z.boolean() }))
    .mutation(({ ctx, input }) => setCalendarSelected(ctx.ws, input.id, input.selected)),
});
