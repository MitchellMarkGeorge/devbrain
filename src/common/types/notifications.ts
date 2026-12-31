/**
 * What became of a test notification (`notifications.sendTest`):
 * - `shown`: the system said it showed it. On macOS that can still be in Notification Center only,
 *   or nowhere if the user turned DevBrain's notifications off after allowing them.
 * - `failed`: the system refused it, as macOS does for an app it hasn't allowed (or an unsigned
 *   build, which it never allows).
 * - `unconfirmed`: the system said neither in time.
 * - `unsupported`: this system shows no notifications at all.
 */
export type NotificationTestResult = 'shown' | 'failed' | 'unconfirmed' | 'unsupported';
