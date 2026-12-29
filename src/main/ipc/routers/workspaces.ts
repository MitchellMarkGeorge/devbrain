import { z } from 'zod';
import { hexColorSchema } from '@common/color';
import type { WorkspaceInfo } from '@common/types';
import { getSetting, setSetting } from '@main/core/settings';
import { devBrainProcedure } from '../procedures';
import { t } from '../trpc';
import { zId, zPage } from '../zod';

// The workspace registry, and which one is open. None of these is about the workspace a call names
// (its envelope's, which wsProcedure reads): each takes the one it is about as input, as it may be
// closed, or be another than the page's. These return a workspace's WorkspaceInfo, never the
// Workspace itself.

const byId = z.object({ id: zId('workspace') });

export const workspacesRouter = t.router({
  list: devBrainProcedure
    .input(zPage)
    .query(({ ctx, input }) => ctx.devBrain.workspaces.listAll(input)),

  // one workspace, open or not, by its id: to name it without a page of the list. Core's
  // not_found for no such workspace.
  get: devBrainProcedure
    .input(byId)
    .query(({ ctx, input }) => ctx.devBrain.workspaces.getById(input.id)),

  // The open workspace, or null: which one it is, so it can't be asked of the one a call names.
  // `/app/$workspaceId` reads it to know whether to open its own
  current: devBrainProcedure.query(({ ctx }) => ctx.devBrain.currentWorkspace?.info ?? null),

  // Closes the open one first, if any, and remembers the new one, so the window opens on it at the
  // next start (runtime/last-page.ts, initialRoute). The renderer calls it when its route names a
  // workspace that isn't open (docs/renderer/routing.md).
  open: devBrainProcedure.input(byId).mutation(async ({ ctx, input }): Promise<WorkspaceInfo> => {
    const workspace = await ctx.devBrain.workspaces.open(input.id);
    // main's own state, which the renderer never reads
    setSetting(ctx.app, 'state.lastWorkspaceId', input.id);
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

  // only the open workspace can be deleted (core's workspace_not_open otherwise)
  delete: devBrainProcedure.input(byId).mutation(async ({ ctx, input }): Promise<void> => {
    await ctx.devBrain.workspaces.delete(input.id);
    if (getSetting(ctx.app, 'state.lastWorkspaceId') === input.id) {
      setSetting(ctx.app, 'state.lastWorkspaceId', null);
    }
  }),
});
