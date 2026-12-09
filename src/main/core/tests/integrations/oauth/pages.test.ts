import { describe, expect, it } from 'vitest';
import {
  BAD_REQUEST_PAGE,
  FAILED_PAGE,
  fillPage,
  fillTemplate,
  finishingPage,
  NOT_FOUND_PAGE,
  PAGE_POLICY,
} from '../../../integrations/oauth/pages';

const STATUS_URL = '/callback/status?t=token';
const FINISHING_PAGE = finishingPage(STATUS_URL);
const PAGES = [FAILED_PAGE, BAD_REQUEST_PAGE, NOT_FOUND_PAGE, FINISHING_PAGE];

const policyOf = (page: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/.exec(page)?.[1];
const scriptsOf = (page: string) => [...page.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);

describe('OAuth loopback pages', () => {
  it('fill in every placeholder', () => {
    for (const page of PAGES) expect(page).not.toMatch(/{{\w*}}/);
  });

  it('throw on a placeholder with no value', () => {
    expect(() => fillTemplate('<p>{{nope}}</p>', {})).toThrow(
      'page.html has no value for {{nope}}',
    );
    // a name an object has by inheritance is still unknown
    expect(() => fillTemplate('{{constructor}}', {})).toThrow('{{constructor}}');
    expect(fillPage({ title: 'T', message: 'M' })).toContain('<h1 id="title">T</h1>');
  });

  // nothing a page could ask for is served, and the policy refuses it anyway
  it('load nothing from the network', () => {
    for (const page of PAGES) {
      expect(page).not.toMatch(/(?:src|href|srcset)="(?!data:)/);
      expect(page).not.toMatch(/url\(|@import/);
    }
  });

  it('allow only their inline styles and data: images, and no script but the Finishing page’s', () => {
    for (const page of [FAILED_PAGE, BAD_REQUEST_PAGE, NOT_FOUND_PAGE]) {
      expect(policyOf(page)).toBe(PAGE_POLICY);
      expect(scriptsOf(page)).toEqual([]);
    }
    expect(PAGE_POLICY).toBe("default-src 'none'; img-src data:; style-src 'unsafe-inline'");
  });

  describe('the Finishing page', () => {
    it('opens on "Finishing the connection…"', () => {
      expect(FINISHING_PAGE).toContain('<title>Finishing the connection… · DevBrain</title>');
      expect(FINISHING_PAGE).toContain('<h1 id="title">Finishing the connection…</h1>');
    });

    it('runs only its one script, by a nonce the policy names, and connects only to itself', () => {
      const policy = policyOf(FINISHING_PAGE)!;
      const nonce = /script-src 'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];
      expect(nonce).toBeDefined();
      expect(policy).toBe(`${PAGE_POLICY}; script-src 'nonce-${nonce}'; connect-src 'self'`);
      expect(scriptsOf(FINISHING_PAGE)).toEqual([` nonce="${nonce}"`]);
      // no inline handlers either
      expect(FINISHING_PAGE).not.toMatch(/\son\w+=/);
    });

    it('has a fresh nonce each time', () => {
      expect(policyOf(finishingPage(STATUS_URL))).not.toBe(policyOf(finishingPage(STATUS_URL)));
    });

    it('asks the status URL and shows what comes back as text only', () => {
      expect(FINISHING_PAGE).toContain(`fetch("${STATUS_URL}"`);
      expect(FINISHING_PAGE).toContain('textContent');
      expect(FINISHING_PAGE).not.toContain('innerHTML');
    });

    it('cannot be ended early by what goes into its script', () => {
      const page = finishingPage('/callback/status?t=</script><script>alert(1)</script>');
      expect(scriptsOf(page)).toHaveLength(1);
      expect(page).toContain('\\u003c/script>');
    });
  });
});
