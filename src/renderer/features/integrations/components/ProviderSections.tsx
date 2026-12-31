import type { ReactNode } from 'react';
import { useMutation, useMutationState, useQuery } from '@tanstack/react-query';
import {
  AuthType,
  IntegrationStatus,
  PROVIDER_INFO,
  SourceType,
  type Calendar as CalendarRow,
  type ExternalSource,
  type Integration,
  type Provider,
  type SourceSyncStatus,
} from '@common/types';
import {
  AccountRow,
  AddAccountRow,
  Button,
  ColourBar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  IntegrationNotice,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Status,
  Switch,
  useFormat,
} from '@renderer/components';
import { ApiKey, More, Restore, SignIn, Syncing } from '@renderer/components/ui/icons';
import { trpc } from '@renderer/ipc';
import { useSetWorkspaceSetting } from '@renderer/shared/hooks/use-set-workspace-setting';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import type { IntegrationFlows } from '../hooks/use-integration-flows';
import { useAuthMethods } from '../hooks/use-auth-methods';
import { accountMeta, calendarsOf, canSignIn, providerHealth, signInLine } from '../lib/providers';
import styles from './IntegrationsPage.module.css';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// An integration's page, under its header (pages.md "Settings", › Google Calendar and
// › Linear): what needs you, its accounts, then what they bring in. Every status comes from core
// and its events; nothing here polls.

/** What an account's provider brings, in the notices' words: "tasks", "events". */
const whatOf = (account: Integration) =>
  account.sources.some((s) => s.sourceType === SourceType.EVENTS) ? 'events' : 'tasks';

const isKey = (account: Integration) => account.authType === AuthType.API_KEY;
const isOff = (account: Integration) => account.status === IntegrationStatus.DISABLED;
const needsYou = (account: Integration) => account.status === IntegrationStatus.NEEDS_REAUTH;

/** The kept-copies offer's words: "3 tasks from Linear are still local copies …" */
export function keptText(count: number, vendor: string): string {
  const one = count === 1;
  const them = one ? 'it' : 'them';
  return `${one ? '1 task' : `${count} tasks`} from ${vendor} ${one ? 'is still a local copy' : 'are still local copies'} from when this account was disconnected. Reattach to sync ${them} again, or keep ${them} as your own.`;
}

/**
 * What needs you, above the accounts. On amber: an account signed out, or its key turned down,
 * with the fix as the page's primary. Offers that can wait are neutral: the tasks a disconnect
 * kept, to reattach or keep; a key account that could sign in instead.
 */
export function ProviderNotices({
  accounts,
  kept,
  flows,
  locked,
}: {
  accounts: readonly Integration[];
  /** tasks a disconnect kept, by account id (`integrations.keptCopies`) */
  kept: ReadonlyMap<string, number>;
  flows: IntegrationFlows;
  locked: boolean;
}) {
  const { trpc } = useWorkspaceApi();
  const methods = useAuthMethods();
  // a reattach or "keep local" running, from the page's flows
  const pendingIds = (key: readonly unknown[]) => ({
    filters: { mutationKey: key, status: 'pending' as const },
    select: (mutation: { state: { variables: unknown } }) =>
      (mutation.state.variables as { id: string }).id,
  });
  const keptBusy = [
    ...useMutationState(pendingIds(trpc.integrations.reattachKept.mutationKey())),
    ...useMutationState(pendingIds(trpc.integrations.keepKeptLocal.mutationKey())),
  ];
  const several = accounts.length > 1;
  const notices: ReactNode[] = [];
  // one primary: the first account that needs you; the others' fixes are default buttons
  let primaryTaken = false;
  for (const account of accounts) {
    const { vendor } = PROVIDER_INFO[account.provider];
    const offerSignIn = isKey(account) && canSignIn(methods, account.provider);
    const signIn = (
      <Button
        size="sm"
        icon={SignIn}
        disabled={locked}
        onClick={() => flows.signInInstead(account)}
      >
        Sign in with {vendor}
      </Button>
    );
    const from = several ? account.accountLabel : 'this account';
    if (needsYou(account)) {
      const primary = !primaryTaken;
      primaryTaken = true;
      notices.push(
        <IntegrationNotice
          key={`${account.id}:needs`}
          data-notice-for={account.id}
          action={
            <span className={styles.alertActions}>
              {offerSignIn && signIn}
              <Button
                variant={primary ? 'primary' : 'default'}
                size="sm"
                icon={isKey(account) ? undefined : Restore}
                disabled={locked}
                onClick={() => flows.reconnect(account)}
              >
                {isKey(account) ? 'Update key…' : 'Reconnect'}
              </Button>
            </span>
          }
        >
          {isKey(account) ? (
            <>
              <b>{vendor} turned down the saved API key.</b> Nothing from {from} is syncing until
              you update it; {whatOf(account)} already here stay.
            </>
          ) : (
            <>
              <b>{vendor} signed DevBrain out.</b> Nothing from {from} is syncing until you sign in
              again; {whatOf(account)} already here stay.
            </>
          )}
        </IntegrationNotice>,
      );
      continue;
    }
    const count = kept.get(account.id) ?? 0;
    if (count > 0) {
      const busy = keptBusy.includes(account.id);
      notices.push(
        <IntegrationNotice
          key={`${account.id}:kept`}
          tone="info"
          data-testid="kept-copies"
          action={
            <span className={styles.alertActions}>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => flows.keepKeptLocal(account)}
              >
                Keep local
              </Button>
              <Button
                size="sm"
                icon={Restore}
                disabled={busy || isOff(account)}
                onClick={() => flows.reattachKept(account, count)}
              >
                Reattach…
              </Button>
            </span>
          }
        >
          {keptText(count, vendor)}
        </IntegrationNotice>,
      );
    } else if (offerSignIn) {
      notices.push(
        <IntegrationNotice
          key={`${account.id}:sign-in`}
          tone="info"
          data-testid="sign-in-offer"
          action={signIn}
        >
          {several ? account.accountLabel : 'This account'} uses an API key. You can sign in with{' '}
          {vendor} instead: DevBrain then asks for read access only, and everything synced stays as
          it is.
        </IntegrationNotice>,
      );
    }
  }
  return notices.length > 0 ? <>{notices}</> : null;
}

/** An account's "…" menu: Sync now, its fix or sign-in, Turn off or on, Disconnect…. */
function AccountMenu({
  account,
  flows,
  locked,
}: {
  account: Integration;
  flows: IntegrationFlows;
  locked: boolean;
}) {
  const { trpc } = useWorkspaceApi();
  const showError = useMutationErrorToast();
  const methods = useAuthMethods();
  const { name, vendor } = PROVIDER_INFO[account.provider];
  const setEnabled = useMutation(
    trpc.integrations.setEnabled.mutationOptions({
      onError: (error) => showError(error, `Couldn't switch ${name}`),
    }),
  );
  const syncNow = useMutation(
    trpc.sync.now.mutationOptions({ onError: (error) => showError(error, "Couldn't sync") }),
  );
  const off = isOff(account);
  const sources = account.sources.filter((s) => s.enabled);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<IconButton icon={More} size="sm" label={`${account.accountLabel}: more`} />}
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          icon={Syncing}
          disabled={off || needsYou(account) || sources.length === 0}
          onClick={() => sources.forEach((s) => syncNow.mutate({ sourceId: s.id }))}
        >
          Sync now
        </DropdownMenuItem>
        {isKey(account) ? (
          <DropdownMenuItem
            icon={ApiKey}
            disabled={locked}
            onClick={() => flows.reconnect(account)}
          >
            Update key…
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            icon={Restore}
            disabled={locked}
            onClick={() => flows.reconnect(account)}
          >
            Reconnect
          </DropdownMenuItem>
        )}
        {isKey(account) && canSignIn(methods, account.provider) && (
          <DropdownMenuItem
            icon={SignIn}
            disabled={locked}
            onClick={() => flows.signInInstead(account)}
          >
            Sign in with {vendor} instead
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={locked || setEnabled.isPending}
          onClick={() => setEnabled.mutate({ id: account.id, enabled: off })}
        >
          {off ? 'Turn on' : 'Turn off'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => void flows.disconnect(account)}>
          Disconnect…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Accounts: a row each, its initial, its name and how it signs in, how it's doing and its menu;
 * then "Add another account". With none yet, Connect, and how it signs in.
 */
export function AccountsSection({
  provider,
  accounts,
  statuses,
  progress,
  flows,
  locked,
}: {
  provider: Provider;
  accounts: readonly Integration[];
  statuses: readonly SourceSyncStatus[];
  /** items each running source has applied so far (sync.progress) */
  progress: ReadonlyMap<string, number>;
  flows: IntegrationFlows;
  locked: boolean;
}) {
  const format = useFormat('minute');
  const methods = useAuthMethods();
  const { name } = PROVIDER_INFO[provider];
  if (accounts.length === 0) {
    return (
      <SettingsSection title="Accounts">
        <SettingsGroup>
          <SettingsRow
            label={`Connect ${name}`}
            description={signInLine(provider, methods)}
            control={
              <Button
                aria-label={`Connect ${name}`}
                disabled={locked}
                onClick={() => flows.connect(provider)}
              >
                Connect
              </Button>
            }
          />
        </SettingsGroup>
      </SettingsSection>
    );
  }
  return (
    <SettingsSection title="Accounts">
      <SettingsGroup>
        {accounts.map((account) => {
          const health = providerHealth({
            accounts: [account],
            statuses,
            now: format.now,
            relative: format.formatRelative,
            time: format.formatTime,
          });
          const applied = account.sources
            .map((s) => progress.get(s.id))
            .find((n) => n !== undefined);
          const text =
            health.text === 'Syncing…' && applied ? `Syncing… ${applied} so far` : health.text;
          return (
            <AccountRow
              key={account.id}
              data-integration-id={account.id}
              name={account.accountLabel}
              description={accountMeta(account).how}
              status={<Status tone={health.tone}>{text}</Status>}
              off={isOff(account)}
              menu={<AccountMenu account={account} flows={flows} locked={locked} />}
            />
          );
        })}
        <AddAccountRow disabled={locked} onClick={() => flows.connect(provider)} />
      </SettingsGroup>
    </SettingsSection>
  );
}

const SOURCE_ROWS: Record<SourceType, { label: string; description: string }> = {
  [SourceType.TASKS]: {
    label: 'Tasks',
    description: 'Issues assigned to you, with their projects.',
  },
  [SourceType.EVENTS]: {
    label: 'Events',
    description: 'Events from the calendars turned on above.',
  },
  [SourceType.VERSION_CONTROL]: {
    label: 'Pull requests',
    description: 'Pull requests and branches for linked tasks.',
  },
};

/** A source's switch: its writes show where it is going while they run. */
function useSourceSwitch() {
  const { trpc } = useWorkspaceApi();
  const showError = useMutationErrorToast();
  const setSource = useMutation(
    trpc.sources.setEnabled.mutationOptions({
      onError: (error) => showError(error, "Couldn't switch the source"),
    }),
  );
  const on = (source: ExternalSource) =>
    setSource.isPending && setSource.variables.id === source.id
      ? setSource.variables.enabled
      : source.enabled;
  return {
    on,
    set: (id: ExternalSource['id'], enabled: boolean) => setSource.mutate({ id, enabled }),
  };
}

/**
 * What comes in: each account's sources, with a switch each. Turning one off pauses it; what it
 * brought in stays.
 */
export function SourcesSection({
  accounts,
  locked,
}: {
  accounts: readonly Integration[];
  locked: boolean;
}) {
  const sources = useSourceSwitch();
  if (accounts.length === 0) return null;
  const several = accounts.length > 1;
  return (
    <SettingsSection title="What comes in">
      <SettingsGroup>
        {accounts.flatMap((account) =>
          account.sources.map((source) => {
            const row = SOURCE_ROWS[source.sourceType];
            const label = row.label.toLowerCase();
            return (
              <SettingsRow
                key={source.id}
                data-source-id={source.id}
                label={several ? `${row.label} · ${account.accountLabel}` : row.label}
                description={row.description}
                control={
                  <Switch
                    checked={sources.on(source)}
                    disabled={isOff(account) || locked}
                    aria-label={
                      several ? `Sync ${label} from ${account.accountLabel}` : `Sync ${label}`
                    }
                    onCheckedChange={(enabled) => sources.set(source.id, enabled)}
                  />
                }
              />
            );
          }),
        )}
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * Google's calendars: one group per account, each calendar with its colour, "Primary" on the
 * account's own, and a switch for whether it syncs. Each switch is saved at once
 * (`calendars.setSelected`), and core syncs the source to bring its events in or take them out.
 */
export function CalendarsSection({
  accounts,
  calendars,
}: {
  accounts: readonly Integration[];
  calendars: readonly CalendarRow[];
}) {
  const { trpc } = useWorkspaceApi();
  const showError = useMutationErrorToast("Couldn't change the calendar");
  const select = useMutation(
    trpc.calendars.setSelected.mutationOptions({ onError: (error) => showError(error) }),
  );
  // the switch being saved shows its new value until the list has it
  const selected = (calendar: CalendarRow) =>
    select.isPending && select.variables.id === calendar.id
      ? select.variables.selected
      : calendar.selected;
  const several = accounts.length > 1;
  return (
    <>
      {accounts.flatMap((account) =>
        account.sources
          .filter((source) => source.sourceType === SourceType.EVENTS)
          .map((source) => {
            const own = calendarsOf(calendars, source.id);
            const paused = isOff(account) || !source.enabled;
            return (
              <SettingsSection
                key={source.id}
                title={several ? `Calendars · ${account.accountLabel}` : 'Calendars'}
              >
                <SettingsGroup aria-label="Calendars">
                  {own.length === 0 ? (
                    <SettingsRow
                      label="No calendars yet"
                      description="They appear after the first sync."
                    />
                  ) : (
                    own.map((calendar) => (
                      <SettingsRow
                        key={calendar.id}
                        compact
                        leading={<ColourBar color={calendar.color ?? 'blue'} height={18} />}
                        label={calendar.name}
                        value={calendar.isPrimary ? 'Primary' : undefined}
                        control={
                          <Switch
                            checked={selected(calendar)}
                            disabled={paused || select.isPending}
                            aria-label={calendar.name}
                            onCheckedChange={(value) =>
                              select.mutate({ id: calendar.id, selected: value })
                            }
                          />
                        }
                      />
                    ))
                  )}
                </SettingsGroup>
              </SettingsSection>
            );
          }),
      )}
    </>
  );
}

/** In DevBrain: the workspace's own setting, whether its calendar shows tasks on their days. */
export function CalendarInDevBrainSection() {
  const workspace = useQuery(trpc.workspaces.current.queryOptions()).data;
  const showTasks = workspace?.settings.calendar.showTasks ?? true;
  const setSetting = useSetWorkspaceSetting();
  return (
    <SettingsSection title="In DevBrain">
      <SettingsGroup>
        <SettingsRow
          label="Show tasks on the calendar"
          description="Tasks with a due date sit on their day."
          control={
            <Switch
              checked={showTasks}
              aria-label="Show tasks on the calendar"
              onCheckedChange={(value) => void setSetting({ path: 'calendar.showTasks', value })}
            />
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}
