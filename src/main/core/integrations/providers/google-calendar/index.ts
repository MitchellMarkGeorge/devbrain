import { AuthType, Provider as ProviderId, SourceType } from '@common/types';
import { Auth } from '../../auth';
import { OAuthConfig } from '../../oauth/types';
import { OAuthClientCredentials, oauthClientFor } from '../oauth-clients';
import { CalendarSource, ExternalAccount, FetchFn, Provider, RequestOptions } from '../provider';
import { GoogleCalendarClient } from './client';
import { GoogleCalendarSource } from './calendars';

export const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
// openid, for the account's subject id, and the two narrow read-only calendar scopes: list the
// calendars, read their events. Both are narrower than calendar.readonly, which would also allow
// reading calendar settings and ACLs. openid is not a sensitive scope and grants no profile data.
export const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
export const SCOPES = ['openid', CALENDAR_LIST_SCOPE, CALENDAR_EVENTS_SCOPE];
// Google's consent screen lets the user untick each calendar permission, and connecting then
// succeeds with a token every sync is refused with (a 403). Both are required, so such a sign-in
// is refused at once. openid can't be unticked, and userinfo answers 401 without it.
export const REQUIRED_SCOPES = [CALENDAR_LIST_SCOPE, CALENDAR_EVENTS_SCOPE];
// Google's token response lists the scopes the token grants, which need not be the strings asked
// for ("The scope included in your request may not match the scope included in your response"):
// a broader one granted to the client before can stand in. Each of these is also accepted by
// calendarList.list or events.list, so a token holding one can sync.
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';
const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const SATISFIED_BY: Record<string, string[]> = {
  [CALENDAR_LIST_SCOPE]: [
    'https://www.googleapis.com/auth/calendar.calendarlist',
    CALENDAR_READONLY_SCOPE,
    CALENDAR_SCOPE,
  ],
  [CALENDAR_EVENTS_SCOPE]: [
    'https://www.googleapis.com/auth/calendar.events',
    CALENDAR_READONLY_SCOPE,
    CALENDAR_SCOPE,
  ],
};

export interface GoogleCalendarProviderOptions {
  fetch: FetchFn;
  now?: () => Date;
  // the OAuth client; defaults to the one the build read from GOOGLE_CLIENT_ID and
  // GOOGLE_CLIENT_SECRET. Without one the provider still syncs, but can't connect.
  client?: OAuthClientCredentials | null;
}

// Connecting is OAuth only: this config is all Google adds, and the flow under ../../oauth does
// the rest.
export function googleOAuthConfig(client: OAuthClientCredentials): OAuthConfig {
  return {
    authorizeUrl: AUTHORIZE_URL,
    tokenUrl: TOKEN_URL,
    revokeUrl: REVOKE_URL,
    clientId: client.clientId,
    // Google issues desktop clients a secret it does not treat as confidential; sent when set
    ...(client.clientSecret && { clientSecret: client.clientSecret }),
    scopes: SCOPES,
    requiredScopes: REQUIRED_SCOPES,
    satisfiedBy: SATISFIED_BY,
    scopeSeparator: ' ',
    // any free port on 127.0.0.1; Google accepts a loopback redirect without registering it
    redirect: { ports: 'any', path: '/callback' },
    extraAuthorizeParams: {
      // a refresh token, so sync keeps working after the hour-long access token expires
      access_type: 'offline',
      // ask again even when consent was given before, so a reconnect also gets a refresh token
      prompt: 'consent',
    },
    clientAuth: 'body',
  };
}

// Google Calendar as a provider. A Google-only feature adds its methods here, and reaches them
// through IntegrationService.withProvider(sourceId, Provider.GOOGLE_CALENDAR, …)
export type GoogleCalendarProvider = Provider & { calendars: CalendarSource };

export function createGoogleCalendarProvider(
  options: GoogleCalendarProviderOptions,
): GoogleCalendarProvider {
  const client = new GoogleCalendarClient(options);
  const credentials =
    options.client === undefined ? oauthClientFor(ProviderId.GOOGLE_CALENDAR) : options.client;
  const oauth = credentials ? googleOAuthConfig(credentials) : undefined;
  return {
    id: ProviderId.GOOGLE_CALENDAR,
    supports: [SourceType.EVENTS],
    authMethods: oauth ? [AuthType.OAUTH] : [],
    ...(oauth && { oauth }),
    getAccount: (auth, options) => getAccount(client, auth, options),
    calendars: new GoogleCalendarSource(client),
  };
}

// The account id is the subject id from userinfo, which stays the same if the account's email
// changes. The label is the email, read as the primary calendar's id, since the scopes grant no
// email claim.
export async function getAccount(
  client: GoogleCalendarClient,
  auth: Auth,
  options: RequestOptions = {},
): Promise<ExternalAccount> {
  const { sub } = await client.getUserInfo(auth, options);
  const primary = await client.getPrimaryCalendar(auth, options);
  return { accountId: sub, label: primary.id, userId: sub };
}
