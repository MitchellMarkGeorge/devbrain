import type { ExternalSourceId, IntegrationId } from '@common/ids';
import type { Provider } from '@common/types';
import { externalSources } from '@main/db/schema/integrations';
import { eq } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import { IntegrationAuthError } from '../shared/errors';
import { readSyncTarget, syncSkipReason, type SyncTarget } from '../sync/sync-state';
import { SyncSkipReason } from '../sync/types';
import type { Auth } from './auth';
import { markNeedsReauth } from './commands';
import { getAuth } from './credentials';
import {
  sourcePartOf,
  type PartSourceType,
  type Provider as ProviderImpl,
  type SourceParts,
} from './providers/provider';
import type { ProviderTypes } from './providers/registry';

/*
 * Reaching a provider. Everything that talks to one goes through here: sync runs, reattaches,
 * history fetches, the calendar picker's refresh, and any provider feature added later.
 *
 * - A feature of a source type (a calendar feature works with every events source, whatever its
 *   provider) uses withSource for one source or forEachSource for all of them, and gets the type's
 *   part of the provider (SourceParts).
 * - A feature specific to one provider uses withProvider, and gets that provider's own
 *   implementation (ProviderTypes).
 *
 * Each checks the source first (sourceProvider), gets fresh auth, and moves the integration to
 * needs_reauth when the provider rejects the credentials.
 */

// what a function that talks to a provider takes, so its signature says that it can
export type ProviderAccess = Pick<
  WorkspaceScope,
  'db' | 'changes' | 'jobs' | 'integrations' | 'now' | 'logger'
>;

// A source whose provider may be asked now, with the provider its integration connected through
export interface SourceProvider {
  target: SyncTarget;
  provider: ProviderImpl;
}

// what a call through withSource or forEachSource is given: the source, the part of its provider
// its type works through (a TaskSource for tasks, a CalendarSource for events), and fresh auth
export interface SourceCall<S> {
  sourceId: ExternalSourceId;
  integrationId: IntegrationId;
  target: SyncTarget;
  source: S;
  auth: Auth;
}

// what a call through withProvider is given: the source and its provider's own implementation
export interface ProviderSourceCall<P> {
  sourceId: ExternalSourceId;
  integrationId: IntegrationId;
  target: SyncTarget;
  provider: P;
  auth: Auth;
}

// a call's result, or why the provider may not be asked for the source now
export type ProviderCallResult<T> = { ok: true; value: T } | { ok: false; reason: SyncSkipReason };

// one source's outcome in forEachSource: its result, why it was not asked, or what it threw
export type SourceOutcome<T> = ProviderCallResult<T> | { ok: false; error: unknown };

export interface ProviderCallOptions {
  // cancels the requests in flight, and stops a caller waiting for a token refresh
  signal?: AbortSignal;
}

/**
 * Whether a source's provider may be asked now, without asking it: the source and its provider,
 * or why not. The source or its integration is off, the integration needs re-authentication,
 * the provider's retry time from a rate-limited run has not passed (syncSkipReason), or no
 * provider is registered for it (unsupported). Reads only. The sync engine uses it before a run,
 * which handles its own failures; anything else uses the with* methods. Throws NotFoundError for
 * an unknown source.
 */
export function sourceProvider(
  ws: Pick<WorkspaceScope, 'db' | 'integrations' | 'now'>,
  sourceId: ExternalSourceId,
): SourceProvider | SyncSkipReason {
  const target = readSyncTarget(ws.db, sourceId);
  const blocked = syncSkipReason(target, ws.now());
  if (blocked) return blocked;
  const provider = ws.integrations.providers.get(target.provider);
  if (!provider) return SyncSkipReason.UNSUPPORTED;
  return { target, provider };
}

/**
 * Runs `call` for one source of `sourceType` with its provider's part for that type (its
 * TaskSource, its CalendarSource) and fresh auth, when sourceProvider lets it. A source of
 * another type, or whose provider lacks the part, is unsupported. Rejected credentials
 * (IntegrationAuthError from auth or the call) move the integration to needs_reauth, then are
 * rethrown; any other failure is rethrown as it is. Throws NotFoundError for an unknown source.
 */
export async function withSource<T extends PartSourceType, R>(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  sourceType: T,
  call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
  options: ProviderCallOptions = {},
): Promise<ProviderCallResult<R>> {
  const found = sourceProvider(ws, sourceId);
  if (typeof found === 'string') return { ok: false, reason: found };
  const { target, provider } = found;
  const source = target.sourceType === sourceType ? sourcePartOf(provider, sourceType) : undefined;
  if (source === undefined) return { ok: false, reason: SyncSkipReason.UNSUPPORTED };
  const { integrationId } = target;
  return callProvider(ws, integrationId, options.signal, (auth) =>
    call({ sourceId, integrationId, target, source, auth }),
  );
}

/**
 * Runs `call` for every source of `sourceType`, whatever its provider, as withSource does for
 * one: all of the workspace's sources of that type, or those of `sourceIds`. They run at once,
 * and apart: one that may not be asked now, or fails, does not stop the others. Resolves each
 * source's outcome by its id: its result, why it was not asked, or what it threw. Never rejects.
 */
export async function forEachSource<T extends PartSourceType, R>(
  ws: ProviderAccess,
  sourceType: T,
  call: (context: SourceCall<SourceParts[T]>) => Promise<R>,
  options: ProviderCallOptions & { sourceIds?: ExternalSourceId[] } = {},
): Promise<Map<ExternalSourceId, SourceOutcome<R>>> {
  const sourceIds =
    options.sourceIds ??
    ws.db
      .select({ id: externalSources.id })
      .from(externalSources)
      .where(eq(externalSources.sourceType, sourceType))
      .all()
      .map((row) => row.id);
  const outcomes = await Promise.all(
    [...new Set(sourceIds)].map(async (sourceId): Promise<[ExternalSourceId, SourceOutcome<R>]> => {
      try {
        return [sourceId, await withSource(ws, sourceId, sourceType, call, options)];
      } catch (error) {
        return [sourceId, { ok: false, error }];
      }
    }),
  );
  return new Map(outcomes);
}

/**
 * Runs `call` for one source with its provider's own implementation, for a feature specific to
 * that provider (a GitHub pull request's checks): `providerId`'s type in ProviderTypes, so the
 * call reaches what only that provider has. A source of another provider is unsupported.
 * Otherwise as withSource: the same check first, fresh auth, needs_reauth on rejected
 * credentials. Throws NotFoundError for an unknown source.
 */
export async function withProvider<P extends Provider, R>(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  providerId: P,
  call: (context: ProviderSourceCall<ProviderTypes[P]>) => Promise<R>,
  options: ProviderCallOptions = {},
): Promise<ProviderCallResult<R>> {
  const found = sourceProvider(ws, sourceId);
  if (typeof found === 'string') return { ok: false, reason: found };
  const { target } = found;
  if (target.provider !== providerId) return { ok: false, reason: SyncSkipReason.UNSUPPORTED };
  // the registry maps each id to that provider's own implementation
  const provider = found.provider as ProviderTypes[P];
  const { integrationId } = target;
  return callProvider(ws, integrationId, options.signal, (auth) =>
    call({ sourceId, integrationId, target, provider, auth }),
  );
}

// gets auth and runs the call; rejected credentials move the integration to needs_reauth
async function callProvider<T>(
  ws: ProviderAccess,
  integrationId: IntegrationId,
  signal: AbortSignal | undefined,
  call: (auth: Auth) => Promise<T>,
): Promise<ProviderCallResult<T>> {
  try {
    const auth = await getAuth(ws, integrationId, { signal });
    return { ok: true, value: await call(auth) };
  } catch (error) {
    // only a reconnect fixes rejected credentials
    if (error instanceof IntegrationAuthError) markNeedsReauth(ws, integrationId);
    throw error;
  }
}
