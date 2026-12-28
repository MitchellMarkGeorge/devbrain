import fs from 'node:fs';
import path from 'node:path';
import license from 'rollup-plugin-license';
import type { Plugin } from 'vite';

// where each build leaves the packages it bundled, for scripts/generate_notices.mts
const NOTICES_DIR = path.resolve(import.meta.dirname, '../dist/notices');

/**
 * Writes the npm packages whose code ended up in a build, with their licenses, to
 * `dist/notices/<build>.json` (rollup-plugin-license). `npm run notices` joins the three builds'
 * into the third-party notices shipped with the app.
 */
export function bundledLicenses(build: 'main' | 'preload' | 'renderer'): Plugin {
  return {
    ...(license({
      thirdParty: {
        multipleVersions: true,
        output(dependencies) {
          fs.mkdirSync(NOTICES_DIR, { recursive: true });
          fs.writeFileSync(
            path.join(NOTICES_DIR, `${build}.json`),
            JSON.stringify(dependencies, null, 2),
          );
        },
      },
    }) as Plugin),
    apply: 'build',
  };
}
