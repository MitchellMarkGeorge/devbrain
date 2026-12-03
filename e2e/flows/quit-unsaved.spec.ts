import fs from 'node:fs';
import { test, expect } from '../support/fixtures';
import { workspaceIdOf } from '../support/app';
import { chooseNew, createWorkspace, goTo } from '../support/ui';

// A quit right after typing, before the body's autosave delay has passed and with the title still
// being edited: the window saves both before the workspace closes.
test('quit: the last edits to a note are saved', async ({ devbrain }) => {
  const { window } = await devbrain.launch();
  await createWorkspace(window, 'Personal');
  await goTo(window, 'Notes');
  const main = window.getByRole('main');
  await chooseNew(window, 'New note');
  await expect(window).toHaveURL(/\/notes\/nte_/);
  const noteId = /\/notes\/(nte_[^/?]+)/.exec(window.url())![1];
  const workspaceId = workspaceIdOf(window)!;

  // the body first, then the title, which saves on leaving it: quit while it has focus
  const body = main.getByRole('textbox', { name: 'Note' });
  await body.click();
  await window.keyboard.type('Typed just before quitting.');
  const title = main.getByRole('heading', { name: 'Title' });
  await title.click();
  await window.keyboard.type('Last edits');
  await devbrain.quit();

  const [note] = devbrain.state.query<{ title: string; preview: string; filePath: string }>(
    workspaceId,
    'SELECT title, preview, file_path AS filePath FROM notes WHERE id = ?',
    noteId,
  );
  expect(note).toMatchObject({ title: 'Last edits', preview: 'Typed just before quitting.' });
  expect(fs.readFileSync(note.filePath, 'utf8')).toContain('Typed just before quitting.');
});
