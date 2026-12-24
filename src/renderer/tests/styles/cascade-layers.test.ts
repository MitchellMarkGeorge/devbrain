// @vitest-environment node
// (it reads the renderer's stylesheets from disk, and draws nothing)
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The renderer's cascade layers (src/renderer/styles/layers.css; src/renderer/components/README.md,
// "Rules"): the design system's styles are layered and everything else isn't, so a page's plain
// class beats a component's own, whatever order the stylesheets load in

const renderer = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, renderer), 'utf8');
const stylesheets = (readdirSync(renderer, { recursive: true }) as string[])
  .map((file) => file.split('\\').join('/'))
  .filter((file) => file.endsWith('.css'))
  .map((file) => [file, read(file)] as const);
const components = stylesheets.filter(([file]) => file.startsWith('components/'));

/** the CSS left at the top level once comments and the given layers' blocks are removed */
function outsideLayers(css: string, layers: string[]): string {
  let rest = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const layer of layers) {
    const opening = new RegExp(`@layer\\s+${layer.replace('.', '\\.')}\\s*\\{`, 'g');
    let match: RegExpExecArray | null;
    while ((match = opening.exec(rest))) {
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth > 0 && end < rest.length) {
        if (rest[end] === '{') depth += 1;
        if (rest[end] === '}') depth -= 1;
        end += 1;
      }
      rest = rest.slice(0, match.index) + rest.slice(end);
      opening.lastIndex = match.index;
    }
  }
  return rest;
}

describe("the renderer's cascade layers", () => {
  it('are declared in order, by the first stylesheet the app and Storybook import', () => {
    expect(read('styles/layers.css')).toMatch(
      /@layer\s+reset,\s*vendor,\s*components,\s*overrides;/,
    );
    const firstImport = (source: string) => /^import\s+'([^']+\.css)';/m.exec(source)?.[1];
    const main = read('main.tsx');
    expect(main.indexOf("import '@renderer/styles/layers.css';")).toBeGreaterThanOrEqual(0);
    expect(main.indexOf("import '@renderer/styles/layers.css';")).toBe(main.indexOf('import '));
    const preview = readFileSync(
      new URL('../../../../.storybook/preview.tsx', import.meta.url),
      'utf8',
    );
    expect(firstImport(preview)).toBe('../src/renderer/styles/layers.css');
    expect(preview.indexOf("import '../src/renderer/styles/layers.css';")).toBe(
      preview.indexOf('import '),
    );
  });

  it('put the base styles in reset, but for the rule that must beat the title bars', () => {
    const rest = outsideLayers(read('styles/base.css'), ['reset']).replace(/\s+/g, ' ').trim();
    expect(rest).toBe(
      ':root:has([data-light-dismiss][data-open]) [data-drag-region] { -webkit-app-region: no-drag; }',
    );
  });

  // `:root:has(…) *` restyles every element whenever one is added anywhere: 86 ms an element in a
  // long note (docs/performance.md, "The drag-region rule")
  it('never follow a :has() on the root with every element', () => {
    const offending = stylesheets
      .filter(([, css]) =>
        /(:root|html|body)[^{},]*:has\([^{]*\)\s*\*\s*[,{]/.test(
          css.replace(/\/\*[\s\S]*?\*\//g, ''),
        ),
      )
      .map(([file]) => file);
    expect(offending).toEqual([]);
  });

  it('mark every drag region, so an open layer can turn it off', () => {
    const dragging = stylesheets
      .filter(([, css]) => /-webkit-app-region:\s*drag/.test(css))
      .map(([file]) => file.replace(/\.module\.css$/, '.tsx'));
    expect(dragging.length).toBeGreaterThan(0);
    for (const file of dragging) expect(read(file), file).toContain('data-drag-region');
  });

  it("put every component's rules in components or overrides", () => {
    expect(components.length).toBeGreaterThan(100);
    const offending = components
      .filter(([, css]) => {
        const rest = outsideLayers(css, ['components', 'overrides']);
        // @property is top-level only
        return rest.replace(/@property[^{]*\{[^}]*\}/g, '').trim() !== '';
      })
      .map(([file]) => file);
    expect(offending).toEqual([]);
  });

  it('leave styles outside the design system unlayered, so they win', () => {
    const offending = stylesheets
      .filter(([file]) => !file.startsWith('components/') && !file.startsWith('styles/'))
      .filter(([, css]) => /@layer/.test(css))
      .map(([file]) => file);
    expect(offending).toEqual([]);
  });

  it('need no [class] to outweigh a component', () => {
    const offending = stylesheets
      .filter(([, css]) => /\[class\]/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')))
      .map(([file]) => file);
    expect(offending).toEqual([]);
  });

  // TipTap would add its base styles unlayered, above every component; RichTextEditor turns that
  // off and styles/tiptap.css holds a copy in the vendor layer, which must match the version installed
  it("hold TipTap's own base styles in vendor, as the installed version has them", () => {
    const tiptap = readFileSync(
      new URL('../../../../node_modules/@tiptap/core/dist/index.js', import.meta.url),
      'utf8',
    );
    const style = /const style = `([\s\S]*?)`;/.exec(tiptap)?.[1];
    expect(style).toBeDefined();
    const normalise = (css: string) =>
      css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/["']/g, "'")
        .replace(/\s+/g, '');
    const copy = read('styles/tiptap.css');
    expect(normalise(copy)).toBe(normalise(`@layer vendor {${style!}}`));
    expect(read('editor/RichTextEditor.tsx')).toContain('injectCSS: false');
  });
});
