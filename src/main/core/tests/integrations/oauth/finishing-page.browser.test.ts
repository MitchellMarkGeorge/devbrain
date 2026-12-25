import { type Browser, type BrowserContext, chromium, type Page } from '@playwright/test';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LoopbackListener, startLoopback } from '../../../integrations/oauth/loopback';
import { SignInOutcome } from '../../../integrations/oauth/types';

// The Finishing page in a real browser (Playwright's Chromium, headless): served by a loopback
// listener, its script asks how the sign-in ended and shows it, under the page's own policy. CI
// installs the browser (.github/workflows/ci.yml); locally, `npx playwright install chromium`.

const STATE = 'state-123';

describe('OAuth — the Finishing page in a browser', { timeout: 30_000 }, () => {
  let browser: Browser;
  const opened: LoopbackListener[] = [];
  const contexts: BrowserContext[] = [];

  beforeAll(async () => {
    browser = await chromium.launch();
  });

  afterAll(async () => {
    await browser?.close();
  });

  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close()));
    for (const listener of opened.splice(0)) listener.close();
  });

  // a listener, and a tab that has followed the provider's redirect to it with a code
  async function signIn(options: { javaScriptEnabled?: boolean } = {}) {
    const listener = await startLoopback({
      ports: 'any',
      path: '/callback',
      state: STATE,
      signal: new AbortController().signal,
    });
    opened.push(listener);
    const context = await browser.newContext(options);
    contexts.push(context);
    const page = await context.newPage();
    // anything the page's policy refused, and every request it made
    const violations: string[] = [];
    const requests: string[] = [];
    page.on('console', (message) => {
      if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
    });
    page.on('pageerror', (error) => violations.push(error.message));
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    return { listener, page, violations, requests };
  }

  async function open(page: Page, listener: LoopbackListener) {
    await page.goto(`${listener.redirectUri}?code=the-code&state=${STATE}`);
    expect(await listener.code).toBe('the-code');
  }

  const heading = (page: Page) => page.locator('h1');
  const message = (page: Page) => page.locator('p');

  it('shows "Finishing the connection…", then the outcome the app gives', async () => {
    const { listener, page, violations, requests } = await signIn();
    await open(page, listener);
    await expect.poll(() => heading(page).textContent()).toBe('Finishing the connection…');
    // the page has asked, and is waiting on the answer
    await expect.poll(() => requests).toContain('/callback/status');

    const outcome: SignInOutcome = {
      ok: false,
      title: 'Wrong account',
      message: 'Try again from DevBrain and sign in as <b>ada</b>@example.com.',
    };
    listener.finish(outcome);
    await expect.poll(() => heading(page).textContent()).toBe('Wrong account');
    // shown as text, markup and all
    expect(await message(page).textContent()).toBe(outcome.message);
    expect(await page.locator('b').count()).toBe(0);
    expect(await page.title()).toBe('Wrong account · DevBrain');

    // the page and its one status request, nothing else, and nothing refused
    expect(requests).toEqual(['/callback', '/callback/status']);
    expect(violations).toEqual([]);
  });

  it('shows "You\'re signed in" for a sign-in that connected, even when told before it asked', async () => {
    const { listener, page, violations } = await signIn();
    const loaded = open(page, listener);
    await listener.code;
    listener.finish({ ok: true });
    await loaded;
    await expect.poll(() => heading(page).textContent()).toBe("You're signed in");
    expect(await message(page).textContent()).toBe(
      'DevBrain is connected. You can close this tab.',
    );
    expect(await page.title()).toBe("You're signed in · DevBrain");
    expect(violations).toEqual([]);
  });

  it('sends the user back to the app when it cannot ask', async () => {
    const { listener, page } = await signIn();
    await page.route('**/callback/status*', (route) => route.abort());
    await open(page, listener);
    await expect.poll(() => heading(page).textContent()).toBe('Something unexpected happened');
    expect(await message(page).textContent()).toBe(
      "This page couldn't get the result. Return to the app to see whether you're signed in.",
    );
  });

  it('stays on "Finishing the connection…" without JavaScript', async () => {
    const { listener, page, requests } = await signIn({ javaScriptEnabled: false });
    await open(page, listener);
    listener.finish({ ok: true });
    expect(await heading(page).textContent()).toBe('Finishing the connection…');
    expect(requests).toEqual(['/callback']);
  });

  it('refuses a script that does not carry the nonce', async () => {
    const { listener, page, violations } = await signIn();
    await open(page, listener);
    // as an injected element would be: the policy names one nonce, and this has none
    // (a string, as this file is typed for Node, without the DOM)
    await page.evaluate(`(() => {
      const script = document.createElement('script');
      script.textContent = 'document.title = "injected"';
      document.body.append(script);
    })()`);
    await expect.poll(() => violations.length).toBeGreaterThan(0);
    expect(await page.title()).not.toBe('injected');
  });
});
