import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft } from '@renderer/components/ui/icons';
import {
  AppShell,
  Button,
  Field,
  Input,
  SwatchPicker,
  WorkspaceTile,
  type Swatch,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { SWATCH_HEX } from '@renderer/shared/lib/workspace/colors';
import { ipcErrorOf } from '@renderer/shared/lib/workspace/errors';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import type { WorkspaceId } from '@common/ids';
import { GetRemindersStep } from '../components/GetRemindersStep';
import styles from './CreateWorkspacePage.module.css';

/**
 * Create workspace (`/workspaces/new`, Figma 7175:20087; pages.md "Onboarding"): a page of its
 * own, from Welcome and from the workspace menu: the workspace's tile in place of the mark, then
 * one bare form in the narrow column (a name, a colour, Create workspace as wide as it). Creating
 * goes to the new workspace, in place of this page in the history, which opens it under the
 * splash. Back (in the panel's corner, or Esc) returns to where it was opened from: Welcome, or
 * the workspace still open behind it.
 *
 * Creating a first workspace (from Welcome, with none open), when the user hasn't been through it
 * before, shows Get reminders in place of the form first: a test notification, so the system's
 * permission is asked for and the user sees reminders work. Continue then goes to the workspace.
 */
export function CreateWorkspacePage() {
  const router = useRouter();
  const navigate = useNavigate();
  const { canGoBack } = useHistoryPosition();
  const open = useQuery(trpc.workspaces.current.queryOptions()).data ?? null;
  const [name, setName] = useState('');
  const [color, setColor] = useState<Swatch>('green');
  const [nameError, setNameError] = useState<string | null>(null);
  // Set as a create is sent, and kept once it has succeeded: the form stays up while the new
  // workspace opens, and `isPending` is a render behind a second click, so a double click (or
  // Enter held down) would create the workspace twice
  const submitted = useRef(false);
  // primed by the loader; until it arrives, the step is left out rather than waited for
  const notificationsChecked = useQuery(trpc.notifications.checked.queryOptions()).data ?? true;
  // the workspace created, while Get reminders is shown before it opens
  const [created, setCreated] = useState<WorkspaceId | null>(null);
  const goTo = (workspaceId: WorkspaceId) =>
    navigate({ to: '/app/$workspaceId', params: { workspaceId }, replace: true });
  const create = useMutation(
    trpc.workspaces.create.mutationOptions({
      onSuccess: (workspace) => {
        if (open === null && !notificationsChecked) setCreated(workspace.id);
        else void goTo(workspace.id);
      },
    }),
  );
  // the step is done once left, tested or not; the workspace opens whether or not that is saved
  const markChecked = useMutation(trpc.notifications.markChecked.mutationOptions());
  const continueToWorkspace = (workspaceId: WorkspaceId) =>
    markChecked.mutate(undefined, { onSettled: () => void goTo(workspaceId) });

  const back = () => {
    if (canGoBack) router.history.back();
    else if (open) navigate({ to: '/app/$workspaceId', params: { workspaceId: open.id } });
    else navigate({ to: '/onboarding' });
  };
  const pending = create.isPending || create.isSuccess;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // no Back once the workspace exists: Get reminders goes on to it
      if (created !== null) return;
      if (event.key === 'Escape' && !event.defaultPrevented && !pending) back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === '') {
      setNameError('Enter a name for the workspace.');
      return;
    }
    if (submitted.current) return;
    submitted.current = true;
    create.mutate(
      { name: name.trim(), color: SWATCH_HEX[color] },
      {
        onError: () => {
          submitted.current = false;
        },
      },
    );
  };

  if (created !== null) {
    return (
      <GetRemindersStep
        name={name.trim()}
        color={color}
        continuing={markChecked.isPending}
        onContinue={() => continueToWorkspace(created)}
      />
    );
  }

  return (
    <AppShell
      surface="plain"
      // the workspace as it will look: its tile follows the name and the colour
      logo={<WorkspaceTile letter={name.trim() || 'W'} color={color} size={48} />}
      title="Create a workspace"
      description={
        open
          ? "A folder with its own tasks, notes and connected accounts. It opens once it's created."
          : 'A folder with its own tasks, notes and connected accounts.'
      }
      back={
        <Button type="button" variant="ghost" size="sm" icon={ArrowLeft} onClick={back}>
          Back
        </Button>
      }
    >
      <form className={styles.form} onSubmit={submit} aria-label="Create workspace" noValidate>
        <Field label="Workspace name" error={nameError ?? undefined}>
          <Input
            value={name}
            autoFocus
            placeholder="Personal"
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
          />
        </Field>
        <Field label="Color">
          <SwatchPicker value={color} onValueChange={setColor} aria-label="Color" />
        </Field>
        {create.error && (
          <p className={styles.error} role="alert">
            {ipcErrorOf(create.error)?.message ?? "The workspace couldn't be created."}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" keys="↵" disabled={pending}>
          Create workspace
        </Button>
      </form>
    </AppShell>
  );
}
