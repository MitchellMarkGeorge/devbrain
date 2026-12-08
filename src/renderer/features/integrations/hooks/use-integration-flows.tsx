import { useCallback, useMemo } from 'react';
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExternalSourceId } from '@common/ids';
import { AuthType, Provider, type Integration, type SourceType } from '@common/types';
import { ConfirmDialog, toast } from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { ChooseCalendarsDialog } from '../components/ChooseCalendarsDialog';
import { countsText, DisconnectDialog } from '../components/DisconnectDialog';
import { SignInDialog } from '../components/SignInDialog';
import { LinearConnectDialog } from '../components/LinearConnectDialog';
import { canSignIn, providerEntry } from '../lib/providers';
import { useAuthMethods } from './use-auth-methods';

/**
 * Whether a connect or reconnect is running, in this window, from any page: the accounts'
 * switches stay locked until it ends. Core refuses them meanwhile too (`integration_busy`), and
 * chooses the status the reconnect writes from the row as it is then; the lock keeps the click
 * from being made at all.
 * Read from React Query's mutation cache, which outlives the page and its dialogs.
 */
export function useConnecting(): boolean {
  const connecting = useMutationState({
    filters: { mutationKey: trpc.integrations.connect.mutationKey(), status: 'pending' },
  });
  const reconnecting = useMutationState({
    filters: { mutationKey: trpc.integrations.reconnect.mutationKey(), status: 'pending' },
  });
  return connecting.length + reconnecting.length > 0;
}

export interface IntegrationFlows {
  /**
   * Connect menu: Linear offers its sign-in, with a key instead (a key only when the build can't
   * sign in to Linear); Google Calendar signs in in the browser
   */
  connect(provider: Provider): void;
  /** a rejected key or sign-in: a new key for a key account, the provider's sign-in again */
  reconnect(integration: Integration): void;
  /**
   * Signs an API key account in with its provider instead: the same account, its sources and
   * synced items kept, its key no longer stored
   */
  signInInstead(integration: Integration): void;
  /** previews what goes, asks, then disconnects */
  disconnect(integration: Integration): Promise<void>;
  chooseCalendars(integration: Integration, sourceId: ExternalSourceId): void;
  /**
   * Asks, then reattaches the `count` tasks a disconnect kept as local copies, replacing what was
   * changed in them since (follow-up "Reconnecting leaves kept tasks detached")
   */
  reattachKept(integration: Integration, count: number): void;
  /** keeps them local, so they are no longer offered */
  keepKeptLocal(integration: Integration): void;
}

/** Google's sign-in came back without a calendar permission the user unticked */
export const SCOPE_MISSING_TEXT =
  'DevBrain needs to see your calendars and their events. Try again and leave both permissions ticked on Google’s page.';

const tasksText = (count: number) => `${count} task${count === 1 ? '' : 's'}`;

/** The Integrations page's dialogs and the writes behind them. */
export function useIntegrationFlows(): IntegrationFlows {
  const modals = useModals();
  const authMethods = useAuthMethods();
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  const workspaceName = useQuery(trpc.workspaces.current.queryOptions()).data?.name ?? 'this';
  const connectOAuth = useMutation(trpc.integrations.connect.mutationOptions());
  const reconnectOAuth = useMutation(trpc.integrations.reconnect.mutationOptions());
  const disconnectMutation = useMutation(trpc.integrations.disconnect.mutationOptions());
  const reattachKeptMutation = useMutation(trpc.integrations.reattachKept.mutationOptions());
  const keepKeptLocalMutation = useMutation(
    trpc.integrations.keepKeptLocal.mutationOptions({
      onError: (error) => showError(error, 'Couldn’t keep the tasks local'),
    }),
  );

  // A provider's sign-in: the waiting dialog while main waits for the browser, closed when it ends.
  // With `integration`, it signs that account in again, or (`switching`) in place of its key.
  const signIn = useCallback(
    async function signInTo(
      provider: Provider,
      options: {
        integration?: Integration;
        switching?: boolean;
        enableSources?: SourceType[];
      } = {},
    ) {
      const { integration, switching = false, enableSources } = options;
      const { name, vendor } = providerEntry(provider);
      const close = modals.open((props) => (
        <SignInDialog
          {...props}
          provider={provider}
          title={
            switching
              ? `Sign In with ${vendor}`
              : integration
                ? `Reconnect ${name}`
                : `Connect ${name}`
          }
          subtitle={integration ? integration.accountLabel : `To the ${workspaceName} workspace`}
          onCancel={() => {
            ipc.integrations.cancelConnect.mutate().catch(() => {});
          }}
        />
      ));
      try {
        const connected = integration
          ? await reconnectOAuth.mutateAsync({ auth: AuthType.OAUTH, id: integration.id })
          : await connectOAuth.mutateAsync({ auth: AuthType.OAUTH, provider, enableSources });
        close();
        toast({
          tone: 'success',
          title: switching
            ? `Signed in with ${vendor}`
            : integration
              ? `${name} reconnected`
              : `${name} connected`,
          // DevBrain can't revoke a key, so the user is told where to
          description: switching
            ? `You can delete the API key in ${vendor}’s settings.`
            : connected.accountLabel,
        });
      } catch (error) {
        close();
        const code = ipcErrorCode(error);
        if (code === 'cancelled') return;
        const action = switching
          ? `Couldn’t sign in with ${vendor}`
          : integration
            ? `Couldn’t reconnect ${name}`
            : `Couldn’t connect ${name}`;
        const tryAgain = { label: 'Try Again', onClick: () => void signInTo(provider, options) };
        if (code === 'integration_scope_missing') {
          // a permission was unticked on Google's page; core stored nothing
          toast({
            tone: 'error',
            title: action,
            description: SCOPE_MISSING_TEXT,
            action: tryAgain,
          });
          return;
        }
        if (code === 'integration_account_mismatch' && integration) {
          // another account or workspace was chosen on the provider's page; core stored nothing
          toast({
            tone: 'error',
            title: action,
            description: `That sign-in was for another account. Sign in as ${integration.accountLabel}.`,
            action: tryAgain,
          });
          return;
        }
        showError(error, action);
      }
    },
    [modals, workspaceName, connectOAuth, reconnectOAuth, showError],
  );

  return useMemo(
    () => ({
      connect(provider) {
        if (provider === Provider.LINEAR) {
          const onSignIn = canSignIn(authMethods, provider)
            ? (enableSources: SourceType[]) => void signIn(provider, { enableSources })
            : undefined;
          modals.open((props) => (
            <LinearConnectDialog {...props} workspaceName={workspaceName} onSignIn={onSignIn} />
          ));
        } else {
          void signIn(provider);
        }
      },
      reconnect(integration) {
        if (integration.authType === AuthType.API_KEY) {
          modals.open((props) => (
            <LinearConnectDialog {...props} workspaceName={workspaceName} reconnect={integration} />
          ));
        } else {
          void signIn(integration.provider, { integration });
        }
      },
      signInInstead(integration) {
        void signIn(integration.provider, { integration, switching: true });
      },
      async disconnect(integration) {
        const { name } = providerEntry(integration.provider);
        let preview;
        try {
          preview = await queryClient.query({
            ...trpc.integrations.previewDisconnect.queryOptions({ id: integration.id }),
            staleTime: 0,
          });
        } catch (error) {
          showError(error, `Couldn’t disconnect ${name}`);
          return;
        }
        modals.open((props) => (
          <DisconnectDialog
            {...props}
            integration={integration}
            preview={preview}
            onDisconnect={(keepLocalCopies) => {
              disconnectMutation
                .mutateAsync({ id: integration.id, keepLocalCopies })
                .then((result) => {
                  const kept = keepLocalCopies ? countsText(result.kept) : null;
                  toast({
                    tone: 'success',
                    title: `${name} disconnected`,
                    // connecting the account again offers to reattach the kept tasks
                    description: kept
                      ? `${kept} kept as local copies. Connect the account again to sync them.`
                      : integration.accountLabel,
                  });
                })
                .catch((error: unknown) => showError(error, `Couldn’t disconnect ${name}`));
            }}
          />
        ));
      },
      chooseCalendars(integration, sourceId) {
        modals.open((props) => (
          <ChooseCalendarsDialog {...props} integration={integration} sourceId={sourceId} />
        ));
      },
      reattachKept(integration, count) {
        const { vendor } = providerEntry(integration.provider);
        const reattach = () => {
          reattachKeptMutation
            .mutateAsync({ id: integration.id })
            .then(({ reattached, failed }) => {
              const left =
                failed.length > 0
                  ? `${tasksText(failed.length)} ${failed.length === 1 ? 'stays' : 'stay'} local. `
                  : '';
              // the first refusal says why; the others are usually the same
              const why = failed.length > 0 ? `${failed[0].message}.` : '';
              toast(
                reattached > 0
                  ? {
                      tone: 'success',
                      title: `${tasksText(reattached)} reattached`,
                      description: failed.length > 0 ? `${left}${why}` : integration.accountLabel,
                    }
                  : { tone: 'error', title: 'Couldn’t reattach the tasks', description: why },
              );
            })
            .catch((error: unknown) => showError(error, 'Couldn’t reattach the tasks'));
        };
        modals.open((props) => (
          <ConfirmDialog
            {...props}
            title={`Reattach ${tasksText(count)}?`}
            description={`They sync from ${vendor} again. Anything changed in them in DevBrain since the disconnect is replaced with ${vendor}’s copy.`}
            actionLabel="Reattach Tasks"
            onConfirm={reattach}
          >
            <KeyScope name="dialog" />
          </ConfirmDialog>
        ));
      },
      keepKeptLocal(integration) {
        keepKeptLocalMutation.mutate({ id: integration.id });
      },
    }),
    [
      modals,
      authMethods,
      workspaceName,
      signIn,
      queryClient,
      showError,
      disconnectMutation,
      reattachKeptMutation,
      keepKeptLocalMutation,
    ],
  );
}
