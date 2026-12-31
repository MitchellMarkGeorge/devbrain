import { useEffect } from 'react';
import { AppShell, Button, WorkspaceTile, type Swatch } from '@renderer/components';
import { useNotificationTest } from '@renderer/shared/hooks/use-notification-test';
import styles from './GetRemindersStep.module.css';

export interface GetRemindersStepProps {
  // the workspace just created, as its tile showed it on the form
  name: string;
  color: Swatch;
  // goes on to the workspace; the check is done either way
  onContinue(): void;
  continuing: boolean;
}

/**
 * Get reminders (pages.md "Onboarding"; not in Figma): the step after creating a first workspace,
 * in the same column, before the workspace opens. It says what reminders are, sends a test
 * notification (on macOS, what makes the system ask whether DevBrain may show them) and says what
 * became of it, with the system's notification settings a click away when it may not have shown.
 * Continue goes to the workspace, tested or not. Enter sends the test until one is sent, then
 * continues; there is no Back, as the workspace already exists.
 */
export function GetRemindersStep({ name, color, onContinue, continuing }: GetRemindersStepProps) {
  const test = useNotificationTest();
  const tested = test.sent;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== 'Enter' ||
        event.defaultPrevented ||
        event.target instanceof HTMLButtonElement
      )
        return;
      if (tested) {
        if (!continuing) onContinue();
      } else if (!test.sending) test.send();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <AppShell
      surface="plain"
      logo={<WorkspaceTile letter={name} color={color} size={48} />}
      title="Get reminders"
      description="While DevBrain is running, it reminds you before your own events and scheduled tasks start. Send a test to check that your computer shows them."
    >
      <div className={styles.column} role="group" aria-label="Get reminders">
        <Button
          variant={tested ? 'default' : 'primary'}
          size="lg"
          keys={tested ? undefined : '↵'}
          disabled={test.sending}
          onClick={test.send}
        >
          {tested ? 'Send another' : 'Send a test notification'}
        </Button>
        {test.message !== null && (
          <p className={styles.result} role="status">
            {test.message}
          </p>
        )}
        {test.canOpenSettings && (
          <Button
            variant="link"
            size="sm"
            className={styles.settingsLink}
            onClick={test.openSettings}
          >
            Open notification settings
          </Button>
        )}
        <Button
          variant={tested ? 'primary' : 'ghost'}
          size="lg"
          keys={tested ? '↵' : undefined}
          disabled={continuing}
          onClick={onContinue}
        >
          {tested ? 'Continue' : 'Skip for now'}
        </Button>
      </div>
    </AppShell>
  );
}
