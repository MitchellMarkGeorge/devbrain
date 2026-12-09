import { randomBytes } from 'node:crypto';
import { BROWSER_PAGE_COLOURS, BROWSER_PAGE_FONT } from '@common/theme';
import logomarkDark from '../../../../renderer/assets/devbrain-logomark-dark.svg?raw';
import logomark from '../../../../renderer/assets/devbrain-logomark.svg?raw';
import { NOT_COMPLETED } from './outcome';
import template from './page.html?raw';

// The pages the loopback listener serves to the browser at the end of a sign-in: page.html, with
// the tokens, the logomark assets as data URIs, and each page's title and message filled in

const dataUri = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg.trim())}`;

const colours = (theme: keyof typeof BROWSER_PAGE_COLOURS) =>
  Object.entries(BROWSER_PAGE_COLOURS[theme])
    .map(([name, value]) => `--${name}: ${value};`)
    .join(' ');

// what every page may load: its inline styles and data: images, nothing else
export const PAGE_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

interface PageParts {
  title: string;
  message: string;
  policy?: string;
  // a whole <script> element, or nothing
  script?: string;
}

export function fillPage({ title, message, policy = PAGE_POLICY, script = '' }: PageParts): string {
  const values: Record<string, string> = {
    title,
    message,
    policy,
    script,
    dark: colours('dark'),
    light: colours('light'),
    font: BROWSER_PAGE_FONT,
    logomark: dataUri(logomark),
    logomarkDark: dataUri(logomarkDark),
  };
  return fillTemplate(template, values);
}

// fills each {{name}}; one with no value is a mistake in the template, so it throws
export function fillTemplate(source: string, values: Record<string, string>): string {
  return source.replace(/{{(\w+)}}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`page.html has no value for {{${name}}}`);
    return values[name];
  });
}

const page = (title: string, message: string) => fillPage({ title, message });

// the provider sent an error (the user declined, say) or no code
export const FAILED_PAGE = page(NOT_COMPLETED.title, NOT_COMPLETED.message);
// a callback without the state DevBrain sent: a stale tab, or another process
export const BAD_REQUEST_PAGE = page(
  'Unexpected sign-in link',
  'DevBrain isn’t waiting for this sign-in. You can close this tab.',
);
export const NOT_FOUND_PAGE = page('Nothing here', 'This page isn’t part of a DevBrain sign-in.');

// What the Finishing page shows. It opens on FINISHING, then shows the outcome the listener sends:
// SIGNED_IN, or the outcome's own title and message. When it can't ask (the listener is gone, a
// 404), it says so and sends the user back to the app, which always shows how it ended.
export const FINISHING = {
  title: 'Finishing the connection…',
  message: 'Return to the app to see the details.',
};
export const SIGNED_IN = {
  title: 'You’re signed in',
  message: 'DevBrain is connected. You can close this tab.',
};
export const ASK_THE_APP = {
  title: 'Something unexpected happened',
  message: 'This page couldn’t get the result. Return to the app to see whether you’re signed in.',
};

// JSON that is safe inside a <script> element: no `<` to end it early
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

// Asks the listener for the outcome (a long poll: it answers once the app knows) and shows it.
// Text goes in with textContent, so an outcome naming an account needs no escaping.
const finishingScript = (statusUrl: string) => `(() => {
  const texts = ${scriptJson({ signedIn: SIGNED_IN, askTheApp: ASK_THE_APP })};
  const show = ({ title, message }) => {
    document.getElementById('title').textContent = title;
    document.getElementById('message').textContent = message;
    document.title = title + ' · DevBrain';
  };
  const isText = (value) => typeof value === 'string' && value.length > 0;
  fetch(${scriptJson(statusUrl)}, { cache: 'no-store', credentials: 'omit' })
    .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
    .then(
      (outcome) => {
        if (outcome && outcome.ok === true) return show(texts.signedIn);
        if (outcome && isText(outcome.title) && isText(outcome.message)) return show(outcome);
        show(texts.askTheApp);
      },
      () => show(texts.askTheApp),
    );
})();`;

// The page the callback that brings the code gets at once: "Finishing the connection…", and a
// script that asks `statusUrl` (same origin) how the sign-in ended. Each page has its own nonce,
// the only way a script runs on it. Without JavaScript it stays on FINISHING.
export function finishingPage(statusUrl: string): string {
  const nonce = randomBytes(16).toString('base64');
  return fillPage({
    ...FINISHING,
    policy: `${PAGE_POLICY}; script-src 'nonce-${nonce}'; connect-src 'self'`,
    script: `<script nonce="${nonce}">${finishingScript(statusUrl)}</script>`,
  });
}
