import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLED_PACKAGES_DIR,
  formatNotices,
  packagedNodeModules,
  readPackageNotice,
  type BundledPackage,
} from '../vite/licenses';

/**
 * Writes dist/THIRD_PARTY_NOTICES.txt, which the package ships (electron-builder.yml's
 * extraResources) and Help › Third-Party Notices opens: the licence of every package the three
 * builds bundled into dist/ (recorded by vite/licenses.ts as each builds), the fonts among them,
 * and the packages electron-builder copies from node_modules as they are. Run by `npm run build`,
 * after the builds. Fails when a build's record is missing; warns about a package that ships no
 * licence file.
 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILDS = ['main', 'preload', 'renderer'];
const OUT = path.join(REPO_ROOT, 'dist/THIRD_PARTY_NOTICES.txt');

const packages = new Map<string, BundledPackage>();
for (const build of BUILDS) {
  const record = path.join(REPO_ROOT, BUNDLED_PACKAGES_DIR, `${build}.json`);
  if (!fs.existsSync(record)) {
    console.error(`No record of what the ${build} build bundled (${record}): run npm run build`);
    process.exit(1);
  }
  for (const pkg of JSON.parse(fs.readFileSync(record, 'utf8')) as BundledPackage[]) {
    packages.set(pkg.dir, pkg);
  }
}
const builderConfig = fs.readFileSync(path.join(REPO_ROOT, 'electron-builder.yml'), 'utf8');
for (const pkg of packagedNodeModules(builderConfig)) packages.set(pkg.dir, pkg);

const notices = [...packages.values()].map((pkg) =>
  readPackageNotice(path.join(REPO_ROOT, pkg.dir)),
);
for (const notice of notices.filter((n) => n.texts.length === 0)) {
  console.warn(`${notice.name} ${notice.version} ships no licence file (${notice.license})`);
}
fs.writeFileSync(OUT, formatNotices(notices));
console.log(`Wrote ${path.relative(REPO_ROOT, OUT)}: ${notices.length} packages`);
