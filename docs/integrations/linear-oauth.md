# Linear OAuth application

DevBrain connects to Linear with OAuth 2.0, authorization code with PKCE over a loopback redirect,
as a public client: it ships a client id and no secret. The flow is the shared one in
`src/main/core/integrations/oauth/`; Linear adds only its `OAuthConfig`
(`src/main/core/integrations/providers/linear/index.ts`).

## The manifest

The OAuth application is registered from a manifest,
`src/main/core/integrations/providers/linear/oauth-app.json`, in
[Linear's OAuth app manifest format](https://linear.app/.well-known/oauth-app-manifest.schema.json).
It is the record of what is registered:

- `distribution: public`, so any Linear workspace can sign in.
- One redirect URI per port in `REDIRECT_PORTS`, as `http://127.0.0.1:<port>/callback`. Linear
  accepts only registered redirect URIs, port included, so the loopback listener tries these ports
  in turn. They are below 32768, so no system's temporary ports for outgoing connections (from
  32768 on Linux, 49152 on macOS and Windows) can be holding one.
  `src/main/core/tests/integrations/linear/oauth.test.ts` fails if the two differ.
- `display.iconUrl`: the app's icon, which the website serves at `https://devbrainapp.dev/icon.png`
  from `build/icon.png` (`website/src/pages/icon.png.ts`). Linear reads it from that address, so
  the site must be live with it before the application is created.
- `grant_types: ["authorization_code"]` only, and no webhook: DevBrain has no server to receive one,
  and sync polls.

Scopes are not part of the manifest: DevBrain asks for `read` in the authorize request.

## Registering an application

For the official application, or your own when building from source:

1. Print the link that opens Linear's **Create OAuth app** page filled in from the manifest:

   ```bash
   node -e "console.log('https://linear.app/settings/api/applications/new?manifest=' + encodeURIComponent(JSON.stringify(require('./src/main/core/integrations/providers/linear/oauth-app.json'))))"
   ```

2. Open it while signed in to the Linear workspace that should own the application (Linear
   recommends one kept for managing it), check the form and create the application.
3. Copy the **client ID** into `.env` as `LINEAR_CLIENT_ID`. DevBrain does not use the client
   secret. A release build needs the variable in its environment (`docs/releasing.md`).

Without `LINEAR_CLIENT_ID`, Linear connects with a personal API key only.

## Changing the redirect ports

The link creates an application; it does not change one. To change the ports, edit
`REDIRECT_PORTS` and the manifest together, then add the new redirect URIs to the registered
application in Linear's settings by hand **before** releasing, and remove the old ones only once no
supported version uses them.

## Tokens

Access tokens last 24 hours. Each refresh returns a new refresh token, valid for 30 days, which
`CredentialStore` stores in place of the old one; a workspace not opened for 30 days has to sign in
again. The authorize request sends `prompt=consent`, so Linear shows its workspace picker every
time: a person can be in several Linear workspaces, each a separate integration, and a reconnect
must be able to choose the one the integration belongs to.
