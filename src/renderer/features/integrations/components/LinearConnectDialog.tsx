import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AuthType, Provider, SourceType, type Integration } from '@common/types';
import {
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  ProviderTile,
  toast,
} from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import { mutationErrorCopy } from '@renderer/shared/lib/mutation-errors';
import { ipcErrorOf } from '@renderer/shared/lib/workspace/errors';
import styles from './IntegrationsPage.module.css';

export interface LinearConnectDialogProps extends ModalProps {
  /** the workspace's name, for "To the ‹name› workspace" */
  workspaceName: string;
  /** the account whose rejected key is being replaced; a new connection without it */
  reconnect?: Pick<Integration, 'id' | 'accountLabel'>;
  /**
   * Starts Linear's sign-in with the sources ticked, once the dialog has closed. Given when the
   * build can sign in to Linear: a new connection then opens on signing in, with the API key as
   * the alternative. Without it, the dialog asks for a key only.
   */
  onSignIn?: (enableSources: SourceType[]) => void;
}

/** Why Linear refused the key, under the field. */
function keyError(error: unknown, reconnect: LinearConnectDialogProps['reconnect']): string {
  const serialized = ipcErrorOf(error);
  switch (serialized?.code) {
    case 'integration_auth':
    case 'invalid_input':
      return 'Linear didn’t accept this key. Check it was copied whole, and try again.';
    case 'integration_already_connected':
      return 'This Linear account is already connected to the workspace.';
    case 'integration_account_mismatch':
      return `This key is for another Linear account. Use a key for ${reconnect?.accountLabel ?? 'the same account'}.`;
    default: {
      const copy = mutationErrorCopy(error, 'Couldn’t connect Linear');
      return copy.description ?? copy.title;
    }
  }
}

/**
 * Connect Linear: signing in with Linear in the browser (with `onSignIn`), or a personal API key
 * (Figma `7165:13724`), and whether to sync its tasks; a key is checked with Linear before it is
 * kept. Signing in comes first, as the filled button, and the key is offered beside Cancel; the sign-in view is not in Figma
 * yet. With `reconnect`, it replaces the key Linear rejected (Update API Key, `7426:43169`),
 * keeping the account's sources.
 */
export function LinearConnectDialog({
  workspaceName,
  reconnect,
  onSignIn,
  ...modal
}: LinearConnectDialogProps) {
  const [method, setMethod] = useState<'sign-in' | 'key'>(
    onSignIn && !reconnect ? 'sign-in' : 'key',
  );
  const [apiKey, setApiKey] = useState('');
  const [tasks, setTasks] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { computer } = usePlatformWords();
  const onDone = (integration: Integration) => {
    modal.onOpenChange(false);
    toast({
      tone: 'success',
      title: reconnect ? 'Linear reconnected' : 'Linear connected',
      description: integration.accountLabel,
    });
  };
  const onError = (failure: unknown) => setError(keyError(failure, reconnect));
  const connect = useMutation(
    trpc.integrations.connect.mutationOptions({ onSuccess: onDone, onError }),
  );
  const update = useMutation(
    trpc.integrations.reconnect.mutationOptions({ onSuccess: onDone, onError }),
  );
  const pending = connect.isPending || update.isPending;

  const enableSources = tasks ? [SourceType.TASKS] : [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (method === 'sign-in') {
      modal.onOpenChange(false);
      onSignIn?.(enableSources);
      return;
    }
    const key = apiKey.trim();
    if (key === '') {
      setError('Paste a personal API key from Linear.');
      return;
    }
    setError(null);
    if (reconnect) {
      update.mutate({ auth: AuthType.API_KEY, id: reconnect.id, apiKey: key });
    } else {
      connect.mutate({
        auth: AuthType.API_KEY,
        provider: Provider.LINEAR,
        apiKey: key,
        enableSources,
      });
    }
  };

  return (
    <Dialog {...modal}>
      {/* a form's width, so the footer holds the other way in beside its two buttons */}
      <DialogContent size="form">
        <KeyScope name="dialog" />
        <form className={styles.dialogForm} onSubmit={submit} noValidate>
          <DialogHeader className={styles.dialogHeader}>
            <ProviderTile provider="linear" size={32} />
            <div>
              <DialogTitle>{reconnect ? 'Update Linear API key' : 'Connect Linear'}</DialogTitle>
              <DialogDescription>
                {reconnect ? reconnect.accountLabel : `To the ${workspaceName} workspace`}
              </DialogDescription>
            </div>
          </DialogHeader>
          {method === 'sign-in' ? (
            <p className={styles.dialogText}>
              Linear’s sign-in page opens in your browser. Choose the workspace to connect and allow
              read access. DevBrain stores the sign-in encrypted on {computer}.
            </p>
          ) : (
            <Field
              label="Personal API key"
              description={`Create one in Linear under Settings › Security & access. DevBrain checks it with Linear, then stores it encrypted on ${computer}. It is never shown again.`}
              error={error ?? undefined}
            >
              <Input
                type="password"
                value={apiKey}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="lin_api_…"
                onChange={(event) => {
                  setApiKey(event.currentTarget.value);
                  setError(null);
                }}
              />
            </Field>
          )}
          {!reconnect && (
            <div className={styles.useFor}>
              <div className={styles.useForLabel}>Use this account for</div>
              <label className={styles.useForCard}>
                <Checkbox
                  className={styles.useForCheck}
                  checked={tasks}
                  onCheckedChange={(checked) => setTasks(checked)}
                />
                <span>
                  <span className={styles.useForTitle}>Tasks</span>
                  <span className={styles.useForDescription}>
                    Issues assigned to you, with their projects. They appear next to your own tasks
                    and are read-only.
                  </span>
                </span>
              </label>
              <p className={styles.useForNote}>You can change this later in Integrations.</p>
            </div>
          )}
          <DialogFooter>
            {onSignIn && !reconnect && (
              // the other way in, at the footer's start, quieter than the main action
              <Button
                variant="ghost"
                type="button"
                className={styles.switchMethod}
                onClick={() => {
                  setMethod(method === 'sign-in' ? 'key' : 'sign-in');
                  setError(null);
                }}
              >
                {method === 'sign-in' ? 'Use an API Key' : 'Sign In Instead'}
              </Button>
            )}
            <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
            <Button
              type="submit"
              // signing in is the recommended way in, so it is the one filled button
              variant={method === 'sign-in' ? 'primary' : undefined}
              disabled={pending}
            >
              {method === 'sign-in'
                ? 'Sign In with Linear'
                : pending
                  ? 'Checking…'
                  : reconnect
                    ? 'Check Key and Update'
                    : 'Check Key and Connect'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
