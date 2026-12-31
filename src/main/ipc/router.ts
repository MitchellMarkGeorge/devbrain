import { t } from './trpc';
import { appRouter as app } from './routers/app';
import { archiveRouter as archive } from './routers/archive';
import { calendarsRouter as calendars } from './routers/calendars';
import { eventsRouter as events } from './routers/events';
import { favoritesRouter as favorites } from './routers/favorites';
import { integrationsRouter as integrations } from './routers/integrations';
import { mentionsRouter as mentions } from './routers/mentions';
import { notesRouter as notes } from './routers/notes';
import { notificationsRouter as notifications } from './routers/notifications';
import { projectsRouter as projects } from './routers/projects';
import { recentsRouter as recents } from './routers/recents';
import { searchRouter as search } from './routers/search';
import { settingsRouter as settings } from './routers/settings';
import { sourcesRouter as sources } from './routers/sources';
import { syncRouter as sync } from './routers/sync';
import { tasksRouter as tasks } from './routers/tasks';
import { timeBlocksRouter as timeBlocks } from './routers/time-blocks';
import { transferRouter as transfer } from './routers/transfer';
import { updatesRouter as updates } from './routers/updates';
import { workspaceRouter as workspace } from './routers/workspace';
import { workspacesRouter as workspaces } from './routers/workspaces';

// Everything the renderer can call, attached in src/main/index.ts. The renderer imports AppRouter
// as a type only (src/renderer/ipc) and calls it through tRPC's client.
export const appRouter = t.router({
  app,
  workspaces,
  workspace,
  settings,
  updates,
  notifications,
  tasks,
  timeBlocks,
  archive,
  calendars,
  integrations,
  sources,
  sync,
  notes,
  projects,
  events,
  favorites,
  recents,
  search,
  mentions,
  transfer,
});

export type AppRouter = typeof appRouter;
