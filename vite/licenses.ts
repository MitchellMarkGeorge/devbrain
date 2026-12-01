import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

// The third-party code and fonts each build bundles into dist/, recorded so the packaged app can
// ship their licences (scripts/generate_notices.mts writes dist/THIRD_PARTY_NOTICES.txt from them).

// where each build writes the packages it bundled: beside dist's three builds, outside every glob
// electron-builder packages (electron-builder.yml `files`)
export const BUNDLED_PACKAGES_DIR = 'dist/licenses';

/**
 * The package a module or asset came from, as `name` (scoped or not) and the folder it is
 * installed in, from the last `node_modules` in its path. Null for the app's own files. Vite marks
 * virtual modules with a NUL prefix and adds queries (`?commonjs-exports`), which are dropped.
 */
export function packageOfFile(file: string): { name: string; dir: string } | null {
  const clean = file.replace(/^\0+/, '').replace(/\?.*$/, '').split(path.sep).join('/');
  const marker = '/node_modules/';
  const at = clean.lastIndexOf(marker);
  if (at === -1) return null;
  const rest = clean.slice(at + marker.length).split('/');
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  if (!name || name.startsWith('.')) return null;
  return { name, dir: path.normalize(clean.slice(0, at + marker.length) + name) };
}

/**
 * Records, in `<root>/dist/licenses/<name>.json`, the folder of every package whose code (a chunk's
 * modules) or assets (fonts, images: an asset's original files) the build put in its output.
 * `root` is the repository.
 */
export function recordBundledPackages(name: string, root: string): Plugin {
  // the build's own root, which an asset's original file names are relative to
  let viteRoot = root;
  return {
    name: 'devbrain:bundled-packages',
    apply: 'build',
    configResolved(config) {
      viteRoot = config.root;
    },
    generateBundle(_options, bundle) {
      const files = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') output.moduleIds.forEach((id) => files.add(id));
        else output.originalFileNames.forEach((file) => files.add(path.resolve(viteRoot, file)));
      }
      const packages = new Map<string, string>();
      for (const file of files) {
        const found = packageOfFile(file);
        if (found) packages.set(found.dir, found.name);
      }
      const outDir = path.join(root, BUNDLED_PACKAGES_DIR);
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(
        path.join(outDir, `${name}.json`),
        `${JSON.stringify(
          [...packages].map(([dir, pkg]) => ({ name: pkg, dir: path.relative(root, dir) })),
          null,
          2,
        )}\n`,
      );
    },
  };
}

// --- The notices file ---------------------------------------------------------------------------

export interface BundledPackage {
  name: string;
  // its folder, relative to the repository
  dir: string;
}

export interface PackageNotice {
  name: string;
  version: string;
  // the SPDX expression from its package.json, or `UNKNOWN`
  license: string;
  homepage: string | null;
  // the text of each licence or notice file it ships, by file name
  texts: { file: string; text: string }[];
}

// LICENSE, LICENCE.md, COPYING, NOTICE, OFL.txt, LICENSE-MIT.txt, …: text, not code (licenses.js)
const LICENCE_FILE = /^(licen[cs]e|copying|notice|ofl)([-_][\w-]+)?(\.(md|markdown|txt|rst))?$/i;

/** The licence and notice files at the top of a package's folder, in name order. */
export function licenceFilesIn(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENCE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function homepageOf(pkg: Record<string, unknown>): string | null {
  if (typeof pkg.homepage === 'string') return pkg.homepage;
  const repository = pkg.repository;
  const url =
    typeof repository === 'string'
      ? repository
      : typeof (repository as { url?: unknown } | undefined)?.url === 'string'
        ? (repository as { url: string }).url
        : null;
  return url?.replace(/^git\+/, '').replace(/\.git$/, '') ?? null;
}

function licenseOf(pkg: Record<string, unknown>): string {
  if (typeof pkg.license === 'string') return pkg.license;
  const legacy = pkg.license ?? pkg.licenses;
  const list = Array.isArray(legacy) ? legacy : legacy ? [legacy] : [];
  const types = list.map((entry) => (entry as { type?: unknown }).type).filter(Boolean);
  return types.length > 0 ? types.join(' OR ') : 'UNKNOWN';
}

/** What the notices say about the package installed in `dir` (absolute). */
export function readPackageNotice(dir: string): PackageNotice {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  return {
    name: String(pkg.name),
    version: String(pkg.version),
    license: licenseOf(pkg),
    homepage: homepageOf(pkg),
    texts: licenceFilesIn(dir).map((file) => ({
      file,
      text: fs.readFileSync(path.join(dir, file), 'utf8').trim(),
    })),
  };
}

/**
 * The packages electron-builder copies from node_modules into the app as they are (the
 * `node_modules/<name>/…` lines of electron-builder.yml's `files`), which no build bundles.
 */
export function packagedNodeModules(builderConfig: string): BundledPackage[] {
  const names = new Set<string>();
  for (const line of builderConfig.split('\n')) {
    const match = /^\s*-\s*['"]?node_modules\/((?:@[^/]+\/)?[^/*'"]+)\//.exec(line);
    if (match) names.add(match[1]);
  }
  return [...names].map((name) => ({ name, dir: `node_modules/${name}` }));
}

const RULE = '-'.repeat(80);

/** The notices file: a header, then each package by name, with its licence texts. */
export function formatNotices(notices: PackageNotice[]): string {
  const sorted = [...notices].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const sections = sorted.map((notice) => {
    const lines = [RULE, `${notice.name} ${notice.version}`, `License: ${notice.license}`];
    if (notice.homepage) lines.push(notice.homepage);
    lines.push('');
    if (notice.texts.length === 0) {
      lines.push(
        `The package includes no licence file; its package.json gives its licence as ${notice.license}.`,
      );
      // the licence's text, from another package under it that ships one
      const donor = sorted.find(
        (other) => other.license === notice.license && other.texts.length > 0,
      );
      if (donor) {
        lines.push(`The text of ${notice.license} is under ${donor.name} ${donor.version}.`);
      }
    } else {
      for (const { text } of notice.texts) lines.push(text, '');
    }
    return lines.join('\n').trimEnd();
  });
  return [
    'DevBrain: third-party notices',
    '',
    'DevBrain includes the third-party software and fonts below, each with its version, licence',
    'and the licence and notice texts it ships with. Electron and Chromium, which DevBrain runs on,',
    'ship their own licences with the app: LICENSE.electron.txt and LICENSES.chromium.html.',
    '',
    ...sections.flatMap((section) => [section, '']),
  ].join('\n');
}
