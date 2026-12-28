import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Writes dist/THIRD-PARTY-NOTICES.txt, the licenses of the open source packages shipped in the
 * app: `npm run notices`, which `npm run build` ends with. electron-builder ships it in the app's
 * resources, and Help › Open Source Licenses opens it.
 *
 * It joins what each build bundled (dist/notices/<build>.json, from rollup-plugin-license:
 * vite/notices.ts) with UNSEEN. Electron's and Chromium's own licenses are beside the app already
 * (LICENSE.electron.txt, LICENSES.chromium.html).
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(REPO_ROOT, 'dist/THIRD-PARTY-NOTICES.txt');
const BUILDS = ['main', 'preload', 'renderer'];

// Shipped, but in no JavaScript bundle, so the plugin doesn't see them: the packages left in
// node_modules (`files` in electron-builder.yml) and the typefaces (src/renderer/styles/fonts.css)
const UNSEEN = [
  'better-sqlite3',
  'electron-log',
  '@fontsource-variable/inter',
  '@fontsource/geist-mono',
];

// the fields used of rollup-plugin-license's Dependency
interface Package {
  name: string;
  version: string;
  license: string | null;
  licenseText: string | null;
  noticeText?: string | null;
}

const read = (file: string) => readFileSync(path.join(REPO_ROOT, file), 'utf8');

const packages: Package[] = [
  ...BUILDS.flatMap((build) => JSON.parse(read(`dist/notices/${build}.json`)) as Package[]),
  ...UNSEEN.map((name) => ({
    ...(JSON.parse(read(`node_modules/${name}/package.json`)) as Package),
    licenseText: read(`node_modules/${name}/LICENSE`),
  })),
];
// one entry for a package that several builds bundled
const unique = [...new Map(packages.map((each) => [`${each.name} ${each.version}`, each]))].sort(
  ([a], [b]) => a.localeCompare(b),
);

const RULE = '-'.repeat(78);
const sections = unique.map(([title, { license, licenseText, noticeText }]) => {
  if (!license && !licenseText) console.warn(`Warning: ${title} states no license`);
  const text = [licenseText, noticeText].flatMap((each) => (each ? [each.trim()] : []));
  return [
    RULE,
    title,
    `License: ${license ?? 'not stated'}`,
    RULE,
    '',
    text.join('\n\n') || 'The package ships no license text.',
    '',
  ].join('\n');
});

writeFileSync(
  OUT,
  `DevBrain: third-party notices

DevBrain is built with the open source packages below. Each is listed with its license.
DevBrain also runs on Electron and Chromium, whose licenses are in LICENSE.electron.txt and
LICENSES.chromium.html, beside the app. better-sqlite3 includes SQLite, which is in the
public domain.

${sections.join('\n')}`,
);
console.log(`Wrote ${unique.length} packages' notices to ${path.relative(REPO_ROOT, OUT)}`);
