import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';

// What reaches the disk, in order: `sync <path>` when a file or directory opened by path is flushed,
// `rename <from> <to>` when one is renamed. Only the note functions' own fs/promises calls are
// recorded; the real ones still run.
const { steps } = vi.hoisted(() => ({ steps: [] as string[] }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = (await importOriginal()) as typeof import('node:fs/promises');
  const open: typeof real.open = async (file, ...rest) => {
    const handle = await real.open(file, ...rest);
    const sync = handle.sync.bind(handle);
    handle.sync = async () => {
      await sync();
      steps.push(`sync ${String(file)}`);
    };
    return handle;
  };
  const rename: typeof real.rename = async (from, to) => {
    await real.rename(from, to);
    steps.push(`rename ${String(from)} ${String(to)}`);
  };
  const mocked = { ...real, open, rename };
  return { ...mocked, default: mocked };
});

const fs = (await import('node:fs/promises')).default;
const { writeNoteFile, updateNoteFile, readNoteFile } = await import('../../local/notes');

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-notes-sync-'));
  steps.length = 0;
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

// Windows can't open a directory to flush it, so syncDirectory skips it there
const dirSynced = process.platform !== 'win32';

describe('note writes — durability', () => {
  it('updateNoteFile flushes the temp file, renames it over the note, then flushes the directory', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'Note' }, 'first');
    steps.length = 0;

    await updateNoteFile(filePath, { id, title: 'Note' }, 'second');

    expect((await readNoteFile(filePath)).content).toBe('second');
    expect(steps).toHaveLength(dirSynced ? 3 : 2);
    const [flushTemp, rename, flushDir] = steps;
    const tempPath = flushTemp.slice('sync '.length);
    expect(path.dirname(tempPath)).toBe(dir);
    expect(path.basename(tempPath)).toMatch(new RegExp(`^\\.${id}\\.md\\.\\d+\\..+\\.tmp$`));
    expect(rename).toBe(`rename ${tempPath} ${filePath}`);
    if (dirSynced) expect(flushDir).toBe(`sync ${dir}`);
  });

  it('writeNoteFile flushes the new note, then its directory', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, 'nested', `${id}.md`);

    await writeNoteFile(filePath, { id, title: 'Note' }, 'body');

    expect((await readNoteFile(filePath)).content).toBe('body');
    expect(steps).toEqual([
      `sync ${filePath}`,
      ...(dirSynced ? [`sync ${path.dirname(filePath)}`] : []),
    ]);
  });

  it('removes the temp file and leaves the note as it was when the write fails', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'Note' }, 'kept');
    const failure = Object.assign(new Error('rename failed'), { code: 'EIO' });
    const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(failure);
    try {
      await expect(updateNoteFile(filePath, { id, title: 'Note' }, 'lost')).rejects.toBe(failure);
    } finally {
      rename.mockRestore();
    }

    expect((await readNoteFile(filePath)).content).toBe('kept');
    expect(await fs.readdir(dir)).toEqual([`${id}.md`]);
  });
});
