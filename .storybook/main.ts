import type { StorybookConfig } from '@storybook/react-vite';

// Storybook for the renderer's components, built with Vite like the renderer itself.
const config: StorybookConfig = {
  stories: ['../src/renderer/**/*.stories.@(ts|tsx)'],
  // the a11y panel runs axe on the story shown (implementation plan, 4.3)
  addons: ['@storybook/addon-a11y'],
  framework: { name: '@storybook/react-vite', options: {} },
  core: { disableTelemetry: true },
  // the renderer's Vite config sets `root: src/renderer`; Storybook needs its own root, so only
  // the path aliases are shared, read from tsconfig.web.json as the renderer reads them
  async viteFinal(config) {
    config.resolve = { ...config.resolve, tsconfigPaths: true };
    return config;
  },
};

export default config;
