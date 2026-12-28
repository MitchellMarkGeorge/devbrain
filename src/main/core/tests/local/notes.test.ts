import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';
import {
  writeNoteFile,
  updateNoteFile,
  readNoteFile,
  deleteNoteFile,
  serializeNoteFile,
  MalformedNoteFileError,
} from '../../local/notes';
import { fileExists } from '../../local/utils';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-notes-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('writeNoteFile / readNoteFile', () => {
  it('writes a file that can be read back with the same id, title, and content', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'My note' }, 'Hello world');

    const result = await readNoteFile(filePath);
    expect(result).toEqual({ id, title: 'My note', content: 'Hello world' });
  });

  it('creates parent directories that do not exist yet', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, 'nested', 'notes', `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'x' }, '');
    expect(await fileExists(filePath)).toBe(true);
  });

  it('refuses to overwrite an existing file', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'first' }, '');

    await expect(writeNoteFile(filePath, { id, title: 'second' }, '')).rejects.toThrow();

    const result = await readNoteFile(filePath);
    expect(result.title).toBe('first');
  });

  it('throws MalformedNoteFileError when front matter is missing', async () => {
    const filePath = path.join(dir, 'plain.md');
    await fs.writeFile(filePath, 'Just a plain markdown file.');

    await expect(readNoteFile(filePath)).rejects.toBeInstanceOf(MalformedNoteFileError);
  });

  it('throws MalformedNoteFileError when front matter is missing required fields', async () => {
    const filePath = path.join(dir, 'incomplete.md');
    const id = generateId('note');
    await fs.writeFile(filePath, serializeNoteFile({ id, title: 'x' }, ''));
    // strip the title field to make the front matter invalid
    const raw = await fs.readFile(filePath, 'utf8');
    await fs.writeFile(filePath, raw.replace(/title:.*\n/, ''));

    await expect(readNoteFile(filePath)).rejects.toBeInstanceOf(MalformedNoteFileError);
  });
});

describe('deleteNoteFile', () => {
  it('deletes an existing file', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'x' }, '');

    await deleteNoteFile(filePath);
    expect(await fileExists(filePath)).toBe(false);
  });

  it('does not throw when the file does not exist', async () => {
    const filePath = path.join(dir, 'never-existed.md');
    await expect(deleteNoteFile(filePath)).resolves.toBeUndefined();
  });
});

describe('updateNoteFile', () => {
  it('lets concurrent writes to one file all succeed, leaving one of them whole and no temp files', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'Note' }, '');

    const contents = Array.from({ length: 20 }, (_, i) => `content ${i}`);
    await Promise.all(contents.map((c) => updateNoteFile(filePath, { id, title: 'Note' }, c)));

    const result = await readNoteFile(filePath);
    expect(contents).toContain(result.content);
    expect(await fs.readdir(dir)).toEqual([`${id}.md`]);
  });
});

describe('updateNoteFile — a write that fails', () => {
  it('leaves no temp file behind, and the note file as it was', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await writeNoteFile(filePath, { id, title: 'Note' }, 'before');
    // a full disk: part of the temp file is written, then the write fails
    const realWriteFile = fs.writeFile.bind(fs);
    const writeFile = vi.spyOn(fs, 'writeFile').mockImplementationOnce(async (file, data) => {
      await realWriteFile(file, String(data).slice(0, 5));
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    });
    try {
      await expect(updateNoteFile(filePath, { id, title: 'Note' }, 'after')).rejects.toThrow(
        'no space left',
      );
    } finally {
      writeFile.mockRestore();
    }

    expect(await fs.readdir(dir)).toEqual([`${id}.md`]);
    expect((await readNoteFile(filePath)).content).toBe('before');
  });
});
