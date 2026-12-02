import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';

// The note functions' own fs/promises calls, through a module the tests can spy on (`vi.spyOn`
// can't reach a real module namespace); the real ones still run.
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = (await importOriginal()) as typeof import('node:fs/promises');
  const mocked = { ...real };
  return { ...mocked, default: mocked };
});

const fs = (await import('node:fs/promises')).default;
const { writeNoteFile, updateNoteFile, readNoteFile } = await import('../../local/notes');

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-notes-atomic-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

async function savedNote() {
  const id = generateId('note');
  const filePath = path.join(dir, `${id}.md`);
  await writeNoteFile(filePath, { id, title: 'Note' }, 'kept');
  return { id, filePath };
}

describe('updateNoteFile — atomic', () => {
  it('writes the whole note to its own temp file, then renames it over the note', async () => {
    const { id, filePath } = await savedNote();
    const rename = vi.spyOn(fs, 'rename');

    await updateNoteFile(filePath, { id, title: 'Note' }, 'new');

    expect(rename).toHaveBeenCalledOnce();
    const [tempPath, target] = rename.mock.calls[0] as [string, string];
    expect(target).toBe(filePath);
    expect(path.dirname(tempPath)).toBe(dir);
    expect(path.basename(tempPath)).toMatch(new RegExp(`^\\.${id}\\.md\\.\\d+\\..+\\.tmp$`));
    expect((await readNoteFile(filePath)).content).toBe('new');
  });

  it.each(['writeFile', 'rename'] as const)(
    'leaves the note as it was, and no temp file, when the %s fails',
    async (step) => {
      const { id, filePath } = await savedNote();
      const failure = Object.assign(new Error(`${step} failed`), { code: 'ENOSPC' });
      vi.spyOn(fs, step).mockRejectedValueOnce(failure);

      await expect(updateNoteFile(filePath, { id, title: 'Note' }, 'lost')).rejects.toBe(failure);

      expect((await readNoteFile(filePath)).content).toBe('kept');
      expect(await fs.readdir(dir)).toEqual([`${id}.md`]);
    },
  );
});
