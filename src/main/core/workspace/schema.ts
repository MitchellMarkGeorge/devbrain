import { z } from 'zod';

// What workspaces.json keeps about a workspace: what belongs to this computer, and a display copy
// of its name, colour and creation time. Those belong to the workspace and live in its folder's
// manifest (manifest.ts), so they move with it; the manifest wins wherever it can be read.
export const registryEntrySchema = z.object({
  id: z.string().startsWith('wsp_'),
  path: z.string(),
  lastOpenedAt: z.number().nullable(),
  // The display copy, written on create, open, import and update, and read only when the folder's
  // manifest can't be (a folder that is gone). Optional: an entry from a DevBrain that dropped it
  // lists without it until the workspace is next opened. DevBrain before manifests kept the only
  // copy here; DevBrain.open writes a manifest from it (moveDetailsToManifests).
  name: z.string().optional(),
  color: z.string().optional(),
  createdAt: z.number().optional(),
});

export const workspaceRegistrySchema = z.record(z.string().startsWith('wsp_'), registryEntrySchema);
