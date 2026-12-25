import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// docs/copy.md: the app's words use the straight apostrophe, never a curly one. The code is held
// to it whole (comments, tests and stories too), so that a string copied from one never brings a
// curly one back.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FOLDERS = ['src', 'e2e', 'scripts'];
const TEXT = /\.(ts|tsx|mts|js|mjs|css|json|html|md|mdx|sql|svg)$/;
const CURLY = /[\u2018\u2019]/;

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesIn(file);
    return TEXT.test(entry.name) ? [file] : [];
  });
}

describe('copy', () => {
  it("has no curly apostrophes (\u2018 \u2019): write ' instead", () => {
    const found = FOLDERS.flatMap((folder) => filesIn(path.join(ROOT, folder))).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          CURLY.test(line) ? [`${path.relative(ROOT, file)}:${index + 1}`] : [],
        ),
    );
    expect(found).toEqual([]);
  });
});
