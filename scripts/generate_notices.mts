import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Writes dist/THIRD-PARTY-NOTICES.txt, the licences of every package shipped in the app:
 * `npm run notices`, which `npm run build` ends with. electron-builder ships it in the app's
 * resources, and Help › Open Source Licenses opens it.
 *
 * The packages are the ones each build bundled (dist/notices/<build>.json, recorded by
 * vite/bundled-packages.ts) and the ones shipped as they are in node_modules (SHIPPED: keep it in
 * step with `files` in electron-builder.yml). Electron's and Chromium's own licences are beside
 * the app already (LICENSE.electron.txt, LICENSES.chromium.html).
 *
 * Fails for a package with no licence text or `license` field, so one is never shipped unnamed.
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const RECORDED = path.join(REPO_ROOT, 'dist/notices');
const OUT = path.join(REPO_ROOT, 'dist/THIRD-PARTY-NOTICES.txt');
const SHIPPED = ['node_modules/better-sqlite3', 'node_modules/electron-log'];
const LICENCE_FILE = /^(licen[sc]e|copying|notice)([.-].*)?$/i;

interface Notice {
  name: string;
  version: string;
  licence: string;
  homepage: string | null;
  texts: string[];
}

if (!existsSync(RECORDED)) {
  throw new Error('dist/notices is missing: run npm run build, which records what it bundles');
}
const dirs = new Set(SHIPPED);
for (const file of readdirSync(RECORDED)) {
  for (const dir of JSON.parse(readFileSync(path.join(RECORDED, file), 'utf8')) as string[]) {
    dirs.add(dir);
  }
}

const notices = new Map<string, Notice>();
for (const dir of dirs) {
  const notice = noticeOf(path.join(REPO_ROOT, dir));
  notices.set(`${notice.name}@${notice.version}`, notice);
}
const sorted = [...notices.values()].sort((a, b) => a.name.localeCompare(b.name));

const RULE = '-'.repeat(78);
const sections = sorted.map((notice) =>
  [
    RULE,
    `${notice.name} ${notice.version}`,
    `Licence: ${notice.licence}`,
    ...(notice.homepage ? [notice.homepage] : []),
    RULE,
    '',
    notice.texts.join('\n\n') ||
      `Licensed under ${notice.licence}; the package ships no licence text.`,
    '',
  ].join('\n'),
);
writeFileSync(
  OUT,
  [
    'DevBrain: third-party notices',
    '',
    'DevBrain is built with the open source packages below. Each is listed with its licence.',
    'DevBrain also runs on Electron and Chromium, whose licences are in LICENSE.electron.txt and',
    'LICENSES.chromium.html, beside the app. better-sqlite3 includes SQLite, which is in the',
    'public domain.',
    '',
    ...sections,
  ].join('\n'),
);
console.log(`Wrote ${sorted.length} packages' notices to ${path.relative(REPO_ROOT, OUT)}`);

function noticeOf(dir: string): Notice {
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license?: string | { type?: string };
    homepage?: string;
    repository?: string | { url?: string };
  };
  const texts = readdirSync(dir)
    .filter((file) => LICENCE_FILE.test(file))
    .sort()
    .map((file) => readFileSync(path.join(dir, file), 'utf8').trim());
  const licence =
    typeof manifest.license === 'string' ? manifest.license : (manifest.license?.type ?? null);
  if (licence === null && texts.length === 0) {
    throw new Error(`${manifest.name} names no licence and ships no licence text`);
  }
  const repository =
    typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
  return {
    name: manifest.name,
    version: manifest.version,
    licence: licence ?? 'see the text below',
    homepage: manifest.homepage ?? repository ?? null,
    texts,
  };
}
