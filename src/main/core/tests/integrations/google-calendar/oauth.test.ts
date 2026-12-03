import { describe, it, expect } from 'vitest';
import { createGoogleCalendarProvider } from '../../../integrations/providers/google-calendar';
import { describeOAuthProvider } from '../oauth/contract';
import { parseStandardTokens } from '../../../integrations/oauth/client';
import { missingScopes } from '../../../integrations/oauth/scopes';
import grantedFixture from '../fixtures/google-calendar/token-granted.json';
import eventsUntickedFixture from '../fixtures/google-calendar/token-events-unticked.json';
import calendarListUntickedFixture from '../fixtures/google-calendar/token-calendar-list-unticked.json';

// placeholder client values; the real ones come from the build environment
const google = createGoogleCalendarProvider({
  fetch,
  client: { clientId: 'test-client.apps.googleusercontent.com', clientSecret: 'test-secret' },
});

describeOAuthProvider(google.oauth!, { name: 'Google Calendar' });

describe('Google Calendar — OAuth config', () => {
  const config = google.oauth!;

  it("uses Google's endpoints", () => {
    expect(config.authorizeUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(config.tokenUrl).toBe('https://oauth2.googleapis.com/token');
    expect(config.revokeUrl).toBe('https://oauth2.googleapis.com/revoke');
  });

  it('asks for openid and the two narrow read-only calendar scopes, space-separated', () => {
    expect(config.scopes).toEqual([
      'openid',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
      'https://www.googleapis.com/auth/calendar.events.readonly',
    ]);
    expect(config.scopeSeparator).toBe(' ');
  });

  it('redirects to any free port and asks for offline access', () => {
    expect(config.redirect.ports).toBe('any');
    expect(config.extraAuthorizeParams).toMatchObject({ access_type: 'offline' });
  });

  it('leaves the secret out when the client has none', () => {
    const withoutSecret = createGoogleCalendarProvider({ fetch, client: { clientId: 'id' } });
    expect(withoutSecret.oauth).not.toHaveProperty('clientSecret');
  });
});

describe('Google Calendar — the scopes a sign-in must grant', () => {
  const config = google.oauth!;
  const EVENTS = 'https://www.googleapis.com/auth/calendar.events.readonly';
  const CALENDAR_LIST = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
  const missing = (json: unknown) => missingScopes(config, parseStandardTokens(json).scopes);

  it('requires both calendar scopes, not openid, which the consent screen does not let go', () => {
    expect(config.requiredScopes).toEqual([CALENDAR_LIST, EVENTS]);
  });

  it('accepts a grant of every scope, in any order and with others Google added', () => {
    expect(missing(grantedFixture)).toEqual([]);
  });

  it('names the scope the user unticked, as a full scope URL', () => {
    expect(missing(eventsUntickedFixture)).toEqual([EVENTS]);
    expect(missing(calendarListUntickedFixture)).toEqual([CALENDAR_LIST]);
    expect(missing({ ...grantedFixture, scope: 'openid' })).toEqual([CALENDAR_LIST, EVENTS]);
  });

  it('compares whole scopes, not a prefix or a short name', () => {
    expect(
      missing({ ...grantedFixture, scope: `openid ${CALENDAR_LIST} calendar.events.readonly` }),
    ).toEqual([EVENTS]);
    expect(
      missing({
        ...grantedFixture,
        scope: `${CALENDAR_LIST} https://www.googleapis.com/auth/calendar.events.owned.readonly`,
      }),
    ).toEqual([EVENTS]);
  });

  it('accepts a broader scope Google returned in place of a required one', () => {
    const scope = (name: string) => `https://www.googleapis.com/auth/${name}`;
    expect(missing({ ...grantedFixture, scope: `openid ${scope('calendar.readonly')}` })).toEqual(
      [],
    );
    expect(missing({ ...grantedFixture, scope: `openid ${scope('calendar')}` })).toEqual([]);
    expect(
      missing({
        ...grantedFixture,
        scope: `${scope('calendar.calendarlist')} ${scope('calendar.events')}`,
      }),
    ).toEqual([]);
    // calendar.events does not let the calendars be listed
    expect(missing({ ...grantedFixture, scope: scope('calendar.events') })).toEqual([
      CALENDAR_LIST,
    ]);
  });

  it('splits an entry holding several scopes, as a provider parser may pass them', () => {
    expect(missingScopes(config, [`openid ${CALENDAR_LIST}  ${EVENTS}`])).toEqual([]);
  });
});
