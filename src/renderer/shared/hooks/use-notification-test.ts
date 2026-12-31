import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { NotificationTestResult } from '@common/types';
import { usePlatform } from '@renderer/components/lib/platform';
import { trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '../lib/mutation-errors';

// What a test notification's result tells the user, in the words of the place that sent it: the
// step after a first workspace (Create workspace) and Settings › Calendar › Reminders.
const RESULT_MESSAGES: Record<NotificationTestResult, string> = {
  // The system can say it showed one it then kept in Notification Center, or showed nowhere (macOS
  // with DevBrain's notifications turned off after allowing them), so even this says where to look.
  shown: "Sent. If you didn't see it, allow notifications for DevBrain in your system settings.",
  failed:
    "Your computer didn't show it. Allow notifications for DevBrain in your system settings, then send another.",
  unconfirmed:
    "Sent, but your computer didn't say whether it showed it. If you didn't see it, allow notifications for DevBrain in your system settings.",
  unsupported: "This computer can't show notifications, so reminders won't appear.",
};

export interface NotificationTest {
  /** Sends a test notification. */
  send(): void;
  sending: boolean;
  /** Whether a test has been sent here, including one still being sent. */
  sent: boolean;
  /** What the last test came to, for the user, or null before one is sent. */
  message: string | null;
  /** Whether this system has notification settings to open (Linux has no one place for them). */
  hasSettings: boolean;
  /** Whether a test's result points at those settings: one sent, and notifications possible. */
  canOpenSettings: boolean;
  /** Opens the system's notification settings (System Settings on macOS, Settings on Windows). */
  openSettings(): void;
}

/**
 * Sends a test notification and says what became of it, with the system's notification settings
 * a click away. On macOS the first test of a signed app is also when the system asks the user
 * whether DevBrain may show notifications.
 */
export function useNotificationTest(): NotificationTest {
  const showError = useMutationErrorToast();
  const platform = usePlatform();
  const test = useMutation(trpc.notifications.sendTest.mutationOptions());
  const [sent, setSent] = useState(false);
  const openSettings = useMutation(
    trpc.notifications.openSettings.mutationOptions({
      onError: (error) => showError(error, "Couldn't open your notification settings"),
    }),
  );
  let message: string | null = null;
  if (test.data !== undefined) message = RESULT_MESSAGES[test.data];
  else if (test.isError) message = "The test couldn't be sent.";
  const result = test.data;
  const hasSettings = platform !== 'linux';
  return {
    send: () => {
      setSent(true);
      test.mutate();
    },
    sending: test.isPending,
    sent,
    message: test.isPending ? null : message,
    hasSettings,
    // where none can show, there is nothing to change
    canOpenSettings:
      hasSettings &&
      !test.isPending &&
      (test.isError || (result !== undefined && result !== 'unsupported')),
    openSettings: () => openSettings.mutate(),
  };
}
