import path from 'node:path';
import { app } from 'electron';
import { z } from 'zod';
import { publicProcedure } from '../procedures';
import { t } from '../trpc';

export const appRouter = t.router({
  ping: publicProcedure.query(() => 'pong'),
  version: publicProcedure.query(() => app.getVersion()),
  // Pops up the app menu at a point in the window (CSS pixels from its top left): the Windows
  // title bar's menu button, as the page draws the title bar there and Windows shows no menu bar.
  // Resolves once the menu closes. A command it runs reports its own changes.
  showMenu: publicProcedure
    .input(z.object({ x: z.number().nonnegative(), y: z.number().nonnegative() }))
    .mutation(({ ctx, input }) => ctx.desktop.showAppMenu(input)),
  // Shows the log file in the file manager. Public: the renderer offers it when DevBrain couldn't
  // open its data folder, the one time nothing else can run.
  showLogFile: publicProcedure.mutation(({ ctx }) => ctx.desktop.showLogFile()),
  // The window's answer to main's `app.flush` event: the edits it had waiting are saved, so the
  // quit or close that asked goes on. Public: a window shows edits whatever is open.
  flushed: publicProcedure
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(({ ctx, input }) => ctx.desktop.editsFlushed(input.requestId)),
  // Shows a file or folder selected in the file manager (Finder, Explorer), or opens its folder
  // when it has gone: an export toast's Show in Finder, with the path the export returned. The one
  // route that takes a path from the renderer: it only reveals it, never opens or reads it, and
  // takes an absolute path only.
  showFile: publicProcedure
    .input(
      z.object({ path: z.string().min(1).refine(path.isAbsolute, 'Must be an absolute path') }),
    )
    .mutation(({ ctx, input }) => ctx.desktop.showItem(input.path)),
});
