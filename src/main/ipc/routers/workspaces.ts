import { z } from 'zod';
import { hexColorSchema } from '@common/color';
import type { WorkspaceInfo } from '@common/types';
import { devBrainProcedure } from '../procedures';
import { t } from '../trpc';
import { zId, zPage } from '../zod';

// The workspace registry. These return a workspace's WorkspaceInfo, never the Workspace itself.

const byId = z.object({ id: zId('workspace') });

export const workspacesRouter = t.router({
  list: devBrainProcedure
    .input(zPage)
    .query(({ ctx, input }) => ctx.devBrain.workspaces.listAll(input)),

  // the open workspace, or null
  current: devBrainProcedure.query(({ ctx }) => ctx.devBrain.currentWorkspace?.info ?? null),

  // Closes the open one first, if any, and remembers the new one, so the window opens on it at the
  // next start (runtime/last-page.ts, initialRoute). The renderer calls it when its route names a
  // workspace that isn't open (docs/renderer/routing.md).
  open: devBrainProcedure.input(byId).mutation(async ({ ctx, input }): Promise<WorkspaceInfo> => {
    const workspace = await ctx.devBrain.workspaces.open(input.id);
    // main's own state, which the renderer never reads
    ctx.devBrain.settings.set('state.lastWorkspaceId', input.id);
    return workspace.info;
  }),

  // creates the workspace without opening it: open it next to use it
  create: devBrainProcedure
    .input(z.object({ name: z.string().trim().min(1), color: hexColorSchema }))
    .mutation(({ ctx, input }): Promise<WorkspaceInfo> => ctx.devBrain.workspaces.create(input)),

  // renames or recolours any workspace, open or not; a field left out keeps its value
  update: devBrainProcedure
    .input(
      z.object({
        id: zId('workspace'),
        name: z.string().trim().min(1).optional(),
        color: hexColorSchema.optional(),
      }),
    )
    .mutation(
      ({ ctx, input: { id, ...options } }): Promise<WorkspaceInfo> =>
        ctx.devBrain.workspaces.update(id, options),
    ),

  // "Open folder…": asks for a folder with the system dialog, then adds that workspace folder
  // (copied into the DevBrain folder) without opening it: open it next to use it. Null when the
  // dialog was cancelled. The path comes from main's own dialog, never from the renderer. Core's
  // workspace_import (with a `reason`), workspace_too_new and workspace_migration say why one
  // can't be added.
  importFolder: devBrainProcedure.mutation(async ({ ctx }): Promise<WorkspaceInfo | null> => {
    const folder = await ctx.desktop.chooseFolder({
      title: 'Open Workspace Folder',
      buttonLabel: 'Open',
    });
    return folder === null ? null : ctx.devBrain.workspaces.import(folder);
  }),

  // Takes a workspace off the list without touching its folder (core's workspace_open for the open
  // one), and forgets it as the workspace to open at the next start
  remove: devBrainProcedure.input(byId).mutation(async ({ ctx, input }): Promise<void> => {
    await ctx.devBrain.workspaces.remove(input.id);
    if (ctx.devBrain.settings.get('state.lastWorkspaceId') === input.id) {
      ctx.devBrain.settings.set('state.lastWorkspaceId', null);
    }
  }),

  // Moves the open workspace's folder to the OS trash (core's workspace_not_open for another).
  // workspace_trash_failed when there is no trash: the workspace is closed and still listed, and
  // `permanently` deletes it for good, which the renderer asks for in a second dialog.
  // `unopenable` trashes one that can't be opened, as it is (the open-error page's Move to Trash).
  delete: devBrainProcedure
    .input(byId.extend({ permanently: z.boolean().optional(), unopenable: z.boolean().optional() }))
    .mutation(async ({ ctx, input: { id, ...options } }): Promise<void> => {
      await ctx.devBrain.workspaces.delete(id, options);
      if (ctx.devBrain.settings.get('state.lastWorkspaceId') === id) {
        ctx.devBrain.settings.set('state.lastWorkspaceId', null);
      }
    }),
});
