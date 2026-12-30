import { expect, it } from 'vitest';
import { createNote, listNotes } from '../notes';
import { createDb, testScope } from './utils';

// a test that forgot its notes folder once wrote note files into the repository's root
it('testScope given no notesPath fails to write a note', async () => {
  const db = createDb();
  await expect(createNote(testScope(db), { title: 'Stray' })).rejects.toThrow(
    'testScope was given no notesPath',
  );
  expect(listNotes(db).items).toEqual([]);
});
