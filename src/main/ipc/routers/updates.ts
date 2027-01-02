import type { UpdateState } from '@common/types';
import {
  checkForUpdates,
  getUpdateState,
  installUpdate,
  openDownloadPage,
} from '@main/core/updates';
import { publicProcedure } from '../procedures';
import { t } from '../trpc';

// Newer versions of DevBrain (src/main/core/updates, docs/releasing.md). Public: updating
// works when DevBrain couldn't load its folder too, as a newer version may be what fixes it.
export const updatesRouter = t.router({
  // the version running, how this copy updates, and where the last check or download has got to
  state: publicProcedure.query(({ ctx }): UpdateState => getUpdateState(ctx.updates)),

  // Checks now, whatever the automaticUpdates setting says, and starts downloading what it finds.
  // Answers once the check has finished; the download reports through `state`. Never fails: a
  // failed check is a state.
  check: publicProcedure.mutation(({ ctx }): Promise<UpdateState> => checkForUpdates(ctx.updates)),

  // Quits, installs the downloaded update and starts the new version. The workspace is closed
  // first, as for any quit.
  install: publicProcedure.mutation(({ ctx }) => installUpdate(ctx.updates)),

  // Opens the website's download page in the browser, for a copy that can't install the update
  // itself. The address is main's own, never input.
  openDownloadPage: publicProcedure.mutation(({ ctx }) => openDownloadPage(ctx.updates)),
});
