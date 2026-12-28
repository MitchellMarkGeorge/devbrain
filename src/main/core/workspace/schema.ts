import { z } from 'zod';
import { isId } from '@common/ids';

// a workspace's id names its folder, so it is checked as one (isId), not only by its prefix
const workspaceId = z.string().refine((value) => isId('workspace', value));

// What workspaces.json keeps about a workspace: only what belongs to this computer. Its name,
// colour and creation time belong to the workspace and live in its folder's manifest
// (manifest.ts), so they move with it.
export const registryEntrySchema = z.object({
  id: workspaceId,
  path: z.string(),
  lastOpenedAt: z.number().nullable(),
  // Written by DevBrain before manifests. DevBrain.open moves them into the manifest and drops them
  // (moveDetailsToManifests); until then, and for a workspace whose folder is gone, they stand in
  // for a missing manifest.
  name: z.string().optional(),
  color: z.string().optional(),
  createdAt: z.number().optional(),
});

export const workspaceRegistrySchema = z.record(workspaceId, registryEntrySchema);
