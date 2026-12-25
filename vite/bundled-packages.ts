import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
// where each build leaves its list, for scripts/generate_notices.mts
export const BUNDLED_PACKAGES_DIR = path.join(REPO_ROOT, 'dist/notices');

/** The folder of the package a module in node_modules belongs to, or null for the app's own. */
export function packageDirOf(moduleId: string): string | null {
  const file = moduleId.replace(/^\0/, '').split('?')[0].replaceAll('\\', '/');
  const at = file.lastIndexOf('/node_modules/');
  if (at === -1) return null;
  const [first, second] = file.slice(at + '/node_modules/'.length).split('/');
  if (!first) return null;
  const name = first.startsWith('@') ? `${first}/${second}` : first;
  return `${file.slice(0, at)}/node_modules/${name}`;
}

/**
 * Records the packages a build bundled, as `dist/notices/<build>.json`: the folders, relative to
 * the repository, of every package in node_modules a module of the bundle came from. The
 * third-party notices shipped with the app are written from these (`npm run notices`), so they
 * name what is in the app, whatever package.json lists it under.
 */
export function recordBundledPackages(build: string): Plugin {
  return {
    name: 'devbrain:record-bundled-packages',
    apply: 'build',
    generateBundle() {
      const dirs = new Set<string>();
      for (const id of this.getModuleIds()) {
        const dir = packageDirOf(id);
        if (dir !== null) dirs.add(path.relative(REPO_ROOT, dir).replaceAll('\\', '/'));
      }
      fs.mkdirSync(BUNDLED_PACKAGES_DIR, { recursive: true });
      fs.writeFileSync(
        path.join(BUNDLED_PACKAGES_DIR, `${build}.json`),
        `${JSON.stringify([...dirs].sort(), null, 2)}\n`,
      );
    },
  };
}
