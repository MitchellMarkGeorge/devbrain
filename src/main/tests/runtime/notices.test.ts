import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noticesPath } from '../../runtime/notices';
import {
  formatNotices,
  licenceFilesIn,
  packageOfFile,
  packagedNodeModules,
  readPackageNotice,
} from '../../../../vite/licenses';

// The third-party notices: what the builds record (vite/licenses.ts), the file
// scripts/generate_notices.mts writes from it, and where the app finds it.

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

describe('noticesPath', () => {
  it("is in the packaged app's resources, and in dist/ in development", () => {
    const resourcesPath = path.resolve('/app/resources');
    const repoRoot = path.resolve('/repo');
    expect(noticesPath({ isPackaged: true, resourcesPath, repoRoot })).toBe(
      path.join(resourcesPath, 'THIRD_PARTY_NOTICES.txt'),
    );
    expect(noticesPath({ isPackaged: false, resourcesPath, repoRoot })).toBe(
      path.join(repoRoot, 'dist', 'THIRD_PARTY_NOTICES.txt'),
    );
  });
});

describe('packageOfFile', () => {
  it('names the package a module or asset came from, scoped or not, nested or not', () => {
    expect(packageOfFile('/repo/node_modules/react/cjs/react.production.js')).toEqual({
      name: 'react',
      dir: path.normalize('/repo/node_modules/react'),
    });
    expect(
      packageOfFile('/repo/node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2'),
    ).toMatchObject({ name: '@fontsource/inter' });
    expect(
      packageOfFile('\0/repo/node_modules/a/node_modules/b/index.js?commonjs-exports'),
    ).toEqual({ name: 'b', dir: path.normalize('/repo/node_modules/a/node_modules/b') });
  });

  it("is null for the app's own files and virtual modules", () => {
    expect(packageOfFile('/repo/src/main/index.ts')).toBeNull();
    expect(packageOfFile('\0vite/preload-helper.js')).toBeNull();
  });
});

describe('packagedNodeModules', () => {
  it("reads the packages electron-builder copies from node_modules, from the repository's config", () => {
    const config = fs.readFileSync(path.join(REPO_ROOT, 'electron-builder.yml'), 'utf8');
    expect(packagedNodeModules(config).map((pkg) => pkg.name)).toEqual([
      'better-sqlite3',
      'bindings',
      'file-uri-to-path',
      'electron-log',
    ]);
  });
});

describe('the notices', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devbrain-notices-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function fakePackage(name: string, pkg: Record<string, unknown>, files: Record<string, string>) {
    const pkgDir = path.join(dir, name);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name, ...pkg }));
    for (const [file, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(pkgDir, file), text);
    }
    return pkgDir;
  }

  it('finds the licence and notice files of a package, and nothing else', () => {
    const pkgDir = fakePackage(
      'font',
      { version: '1.0.0' },
      {
        'OFL.txt': 'ofl',
        LICENSE: 'mit',
        'LICENSE-APACHE': 'apache',
        'NOTICE.md': 'n',
        'README.md': 'r',
        'licenses.js': 'x',
        'license.d.ts': 'x',
      },
    );
    expect(licenceFilesIn(pkgDir)).toEqual(['LICENSE', 'LICENSE-APACHE', 'NOTICE.md', 'OFL.txt']);
  });

  it("gives each package's version, licence and texts, and the licence's text when it has none", () => {
    const withText = readPackageNotice(
      fakePackage(
        'apache-pkg',
        { version: '2.0.0', license: 'Apache-2.0', repository: 'git+https://x.test/a.git' },
        { LICENSE: 'Apache License\nVersion 2.0\n' },
      ),
    );
    const without = readPackageNotice(
      fakePackage('bare', { version: '0.1.0', license: 'Apache-2.0' }, {}),
    );
    const legacy = readPackageNotice(
      fakePackage('old', { version: '1.0.0', licenses: [{ type: 'MIT' }] }, { LICENCE: 'MIT' }),
    );
    expect(withText).toMatchObject({ homepage: 'https://x.test/a', license: 'Apache-2.0' });
    expect(legacy.license).toBe('MIT');

    const text = formatNotices([without, withText, legacy]);
    expect(text).toMatch(/^DevBrain: third-party notices/);
    // by name
    expect(text.indexOf('apache-pkg 2.0.0')).toBeLessThan(text.indexOf('bare 0.1.0'));
    expect(text).toContain('Apache License\nVersion 2.0');
    expect(text).toContain('The text of Apache-2.0 is under apache-pkg 2.0.0.');
  });

  it('covers the fonts and the packages the app ships, once built', () => {
    const file = path.join(REPO_ROOT, 'dist', 'THIRD_PARTY_NOTICES.txt');
    if (!fs.existsSync(file)) return; // npm run build writes it
    const text = fs.readFileSync(file, 'utf8');
    for (const name of [
      '@fontsource/inter',
      '@fontsource/geist-mono',
      'react',
      'better-sqlite3',
      'electron-log',
    ]) {
      expect(text).toMatch(new RegExp(`^${name.replace('/', '\\/')} \\d`, 'm'));
    }
    expect(text).toContain('SIL Open Font License');
  });
});
