import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';
import {
  writeNoteFile,
  updateNoteFile,
  retitleNoteFile,
  readNoteFile,
  deleteNoteFile,
  serializeNoteFile,
  MalformedNoteFileError,
  NoteFileMissingError,
  recreateNoteFile,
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
});

describe('readNoteFile — files written or changed outside DevBrain', () => {
  async function file(raw: string) {
    const filePath = path.join(dir, `${generateId('note')}.md`);
    await fs.writeFile(filePath, raw);
    return filePath;
  }

  it('reads a file with no front matter as all body', async () => {
    expect(await readNoteFile(await file('Just a plain markdown file.'))).toEqual({
      id: null,
      title: null,
      content: 'Just a plain markdown file.',
    });
  });

  it('reads a file with no front matter after its byte order mark, with CRLF as LF', async () => {
    expect(await readNoteFile(await file('\ufeff# Plan\r\n\r\nBody\r\n'))).toEqual({
      id: null,
      title: null,
      content: '# Plan\n\nBody\n',
    });
  });

  it('reads front matter without an id or title as the body after it', async () => {
    const id = generateId('note');
    const raw = serializeNoteFile({ id, title: 'x' }, 'Body').replace(/title:.*\n/, '');
    expect(await readNoteFile(await file(raw))).toEqual({ id, title: null, content: 'Body' });
    expect(await readNoteFile(await file('---\ntags: [a]\n---\nBody'))).toEqual({
      id: null,
      title: null,
      content: 'Body',
    });
  });

  it('reads an id or title that is not text as none', async () => {
    expect(await readNoteFile(await file('---\nid: 12\ntitle: [a]\n---\nBody'))).toEqual({
      id: null,
      title: null,
      content: 'Body',
    });
  });

  it('throws MalformedNoteFileError for front matter that is not valid YAML', async () => {
    await expect(
      readNoteFile(await file('---\ntitle: [unclosed\n---\nBody')),
    ).rejects.toBeInstanceOf(MalformedNoteFileError);
  });

  it('throws MalformedNoteFileError for front matter that is not key-value pairs', async () => {
    await expect(readNoteFile(await file('---\n- a\n- b\n---\nBody'))).rejects.toBeInstanceOf(
      MalformedNoteFileError,
    );
  });

  it('throws NoteFileMissingError for a missing file', async () => {
    await expect(readNoteFile(path.join(dir, 'gone.md'))).rejects.toBeInstanceOf(
      NoteFileMissingError,
    );
  });
});

describe('recreateNoteFile', () => {
  it('writes an empty file where there is none', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);

    const record = await recreateNoteFile(filePath, { id, title: 'Plan' });
    expect(record).toMatchObject({
      fileHash: expect.stringMatching(/^[0-9a-f]{40}$/),
      fileSize: (await fs.stat(filePath)).size,
      fileMtime: expect.any(Date),
    });
    expect(await readNoteFile(filePath)).toEqual({ id, title: 'Plan', content: '' });
  });

  it('leaves a file that is there as it is', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await fs.writeFile(filePath, 'Came back');

    expect(await recreateNoteFile(filePath, { id, title: 'Plan' })).toBeNull();
    expect(await fs.readFile(filePath, 'utf8')).toBe('Came back');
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

describe('front matter written by another app', () => {
  async function noteWith(frontmatter: string, body = 'Body\n') {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await fs.writeFile(filePath, `---\n${frontmatter}---\n${body}`);
    return { id, filePath };
  }

  it('keeps the keys other than id and title, as written and in order, through a save', async () => {
    const { id, filePath } = await noteWith(
      'tags: [work, ideas]\nid: old\n# when I started it\ncreated: 2024-01-05\ntitle: Old\naliases:\n- Plans\n',
    );

    await updateNoteFile(filePath, { id, title: 'Plan' }, 'New body');

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      `---\nid: ${id}\ntitle: Plan\ntags: [work, ideas]\n# when I started it\ncreated: 2024-01-05\naliases:\n- Plans\n---\nNew body`,
    );
  });

  it('keeps a block scalar with blank lines whole', async () => {
    const { id, filePath } = await noteWith(
      'id: x\ntitle: T\nsummary: |\n  first\n\n  second\nrating: 3\n',
    );

    await updateNoteFile(filePath, { id, title: 'T' }, '');

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      `---\nid: ${id}\ntitle: T\nsummary: |\n  first\n\n  second\nrating: 3\n---\n`,
    );
  });

  it('writes the values out again when the YAML is not split by key (a flow mapping)', async () => {
    const { id, filePath } = await noteWith('{id: x, title: T, tags: [a, b]}\n');

    await updateNoteFile(filePath, { id, title: 'T' }, 'Body');

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      `---\nid: ${id}\ntitle: T\ntags:\n  - a\n  - b\n---\nBody`,
    );
  });

  it('refuses to save over front matter that is not valid YAML, writing nothing', async () => {
    const raw = 'id: x\ntitle: [unclosed\n';
    const { id, filePath } = await noteWith(raw);

    await expect(updateNoteFile(filePath, { id, title: 'T' }, 'Body')).rejects.toBeInstanceOf(
      MalformedNoteFileError,
    );
    expect(await fs.readFile(filePath, 'utf8')).toBe(`---\n${raw}---\nBody\n`);
    expect(await fs.readdir(dir)).toEqual([`${id}.md`]);
  });

  it('writes a missing file anew', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);

    await updateNoteFile(filePath, { id, title: 'T' }, 'Body');

    expect(await readNoteFile(filePath)).toEqual({ id, title: 'T', content: 'Body' });
  });
});

describe('retitleNoteFile', () => {
  it('rewrites the title, keeping the body and the other keys', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    await fs.writeFile(
      filePath,
      `---\nid: ${id}\ntitle: Old\ntags:\n  - work\n---\n\nBody *here*\n`,
    );

    expect(await retitleNoteFile(filePath, { id, title: 'New: a "title"' })).toMatchObject({
      fileSize: (await fs.stat(filePath)).size,
    });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      `---\nid: ${id}\ntitle: 'New: a "title"'\ntags:\n  - work\n---\n\nBody *here*\n`,
    );
  });

  it('leaves a missing file missing', async () => {
    const filePath = path.join(dir, 'gone.md');

    expect(await retitleNoteFile(filePath, { id: generateId('note'), title: 'T' })).toBeNull();
    expect(await fileExists(filePath)).toBe(false);
  });
});

describe('the record of a write', () => {
  it('is the SHA-1, size and modification time of the bytes written', async () => {
    const id = generateId('note');
    const filePath = path.join(dir, `${id}.md`);
    const created = await writeNoteFile(filePath, { id, title: 'Café' }, 'Body ✓');
    const saved = await updateNoteFile(filePath, { id, title: 'Café' }, 'Body ✓✓');

    const bytes = await fs.readFile(filePath);
    expect(saved).toEqual({
      fileHash: createHash('sha1').update(bytes).digest('hex'),
      fileSize: bytes.length,
      fileMtime: new Date(Math.floor((await fs.stat(filePath)).mtimeMs)),
    });
    expect(created.fileHash).not.toBe(saved.fileHash);
  });
});
