import type { StorybookConfig } from '@storybook/react-vite';

// Storybook for the renderer's components, built with Vite like the renderer itself.
const config: StorybookConfig = {
  stories: ['../src/renderer/**/*.stories.@(ts|tsx)'],
  addons: [],
  framework: { name: '@storybook/react-vite', options: {} },
  core: { disableTelemetry: true },
  // the renderer's Vite config sets `root: src/renderer`; Storybook needs its own root, so only
  // the path aliases are shared, read from tsconfig.web.json as the renderer reads them
  async viteFinal(config) {
    config.resolve = { ...config.resolve, tsconfigPaths: true };
    // a proposal: STORYBOOK_ICONS=hugeicons draws every Lucide icon that has a Hugeicons match with
    // it instead (screens/Proposals/hugeicons), to try the softer set across the whole window
    if (process.env.STORYBOOK_ICONS === 'hugeicons') {
      const shim = new URL(
        '../src/renderer/components/screens/Proposals/hugeicons/lucide-shim.ts',
        import.meta.url,
      ).pathname;
      const existing = config.resolve.alias ?? [];
      const alias = Array.isArray(existing)
        ? existing
        : Object.entries(existing).map(([find, replacement]) => ({ find, replacement }));
      config.resolve.alias = [{ find: /^lucide-react$/, replacement: shim }, ...alias];
    }
    return config;
  },
};

export default config;
