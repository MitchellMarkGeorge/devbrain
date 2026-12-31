import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppScope } from '@main/core';
import { WORKSPACE_OPTIONS } from '@main/core/tests/utils';
import {
  appProcedure,
  publicProcedure,
  workspaceBuildingProcedure,
  wsProcedure,
} from '@main/ipc/procedures';
import { attachRouter } from '@main/ipc/server';
import { t } from '@main/ipc/trpc';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, openWorkspace, tempDevBrain, testContext } from './helpers';

// Which routes can reach what a workspace is built with: the keychain, the network, the migrations.

let app: AppScope;
let cleanup: () => Promise<void>;
// what each base procedure's route found on its context
let seen: Record<string, unknown>;

const see = (name: string) => (opts: { ctx: { workspaceOptions: unknown } }) => {
  seen[name] = opts.ctx.workspaceOptions;
};
const router = t.router({
  public: publicProcedure.query(see('public')),
  app: appProcedure.query(see('app')),
  building: workspaceBuildingProcedure.query(see('building')),
  ws: wsProcedure.query(see('ws')),
});

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  seen = {};
  attachRouter(router, { createContext: testContext(app) });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

describe('what a workspace is built with', () => {
  it('reaches only the routes that open, create or import one', async () => {
    await openWorkspace(app, await createWorkspace(app, 'Work'));
    for (const path of ['public', 'app', 'building', 'ws']) {
      expect(await call(path)).toMatchObject({ ok: true });
    }
    expect(seen).toEqual({
      public: undefined,
      app: undefined,
      building: WORKSPACE_OPTIONS,
      ws: undefined,
    });
  });
});
