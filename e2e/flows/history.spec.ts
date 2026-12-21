import { test, expect } from '../support/fixtures';
import { createWorkspace, goTo } from '../support/ui';

// The window bar's arrows read the browser's own history (docs/renderer/routing.md, "Back and
// Forward"). Chromium keeps 50 entries at most, which only the real app shows: the renderer's
// routing tests run over a fake history with no limit.
test('history: Back and Forward work after more navigations than Chromium keeps, and after a reload', async ({
  devbrain,
}) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  for (let i = 0; i < 30; i++) {
    await goTo(window, 'Notes');
    await goTo(window, 'Tasks');
  }
  const back = window.getByRole('button', { name: 'Back', exact: true });
  const forward = window.getByRole('button', { name: 'Forward', exact: true });
  await expect(forward).toBeDisabled();

  await back.click();
  await expect(window).toHaveURL(/\/notes/);
  await expect(forward).toBeEnabled();
  await forward.click();
  await expect(window).toHaveURL(/\/tasks/);
  await expect(forward).toBeDisabled();

  // the history outlives a reload, and so do the arrows
  await window.reload();
  await expect(back).toBeEnabled();
});
