import type { NotificationTestResult } from '@common/types';
import { getSetting, setSetting } from '@main/core/settings';
import { appProcedure, publicProcedure } from '../procedures';
import { t } from '../trpc';

// The system's notifications, which reminders are shown as: a test the user can send to see that
// they show, the system's settings for them, and whether the user has been through the check that
// follows creating a first workspace (Create workspace's "Get reminders" step).
export const notificationsRouter = t.router({
  // Shows a test notification and returns what the system said of it. Changes nothing.
  sendTest: publicProcedure.mutation(
    ({ ctx }): Promise<NotificationTestResult> => ctx.desktop.sendTestNotification(),
  ),
  // Opens the system's notification settings; fails on Linux, which has none to open
  openSettings: publicProcedure.mutation(({ ctx }) => ctx.desktop.openNotificationSettings()),
  // whether the check after a first workspace has been done (the app's state, not a setting)
  checked: appProcedure.query(({ ctx }): boolean =>
    getSetting(ctx.app, 'state.notificationsChecked'),
  ),
  // the check has been done, so it isn't shown again
  markChecked: appProcedure.mutation(({ ctx }) => {
    setSetting(ctx.app, 'state.notificationsChecked', true);
  }),
});
