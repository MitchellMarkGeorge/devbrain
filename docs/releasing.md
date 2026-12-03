# Releasing DevBrain

How a version of DevBrain is numbered, built for each platform, checked and signed, and what is
still done by hand. The release workflow (`.github/workflows/release.yml`) builds every platform's
installer from a tag and puts them on a draft GitHub release. Nothing has been released yet: read
**Before the first release** first.

## Before the first release

- **The app id is chosen:** `dev.devbrainapp.app` (`appId` in `electron-builder.yml`), from
  DevBrain's domain, `devbrainapp.dev`. macOS uses it as the bundle id (Keychain items, preferences,
  notarization, the Developer ID profile), Windows as the app's identity (taskbar, notifications,
  the uninstaller's registry key) and Linux to name the launcher (`desktopName` in `package.json`,
  `<app id>.desktop`, with `linux.syncDesktopName`). Changing it after a release makes the OS treat
  the new version as another app, so it stays as it is once anyone has installed a build.
- Set up the `release` environment and its secrets (**The release workflow**, below), and run the
  workflow once by hand as a dry run.
- Set up signing for macOS and Windows (below); unsigned builds are for testing only.

## Versions

The version is `version` in `package.json` (semantic versioning). It names the installers
(`DevBrain-<version>-<arch>.dmg`, …) and is what the app reports (`app.getVersion()`).

To release a version:

1. On an up-to-date `main`, bump the version and push it with its tag:

   ```bash
   npm version minor   # or patch / major / 1.0.0: updates package.json and package-lock.json,
                       # commits, and tags v<version>
   git push --follow-tags
   ```

2. The tag starts the release workflow. Approve its run if the `release` environment asks for it.
   It fails at once if the tag isn't `v` and `package.json`'s version.
3. When it finishes, the draft release for the tag has the four installers and `SHA256SUMS.txt`.
   Download each installer and check it (**Checking a build**).
4. Write the notes on the draft (below) and publish it.
5. Rebuild the website (below).

The tag marks the commit each platform is built from. A workspace's database is migrated forward on
open and never back (`src/main/db/migrations`), so a release with a new migration can't be
downgraded to one without it: say so in its notes.

Release notes are written by hand for now, from the merged pull requests since the last tag
(`git log --merges v<last>..v<new>`), on the draft GitHub release the workflow made.

Then rebuild the website by hand, so its download page and changelog show the release: it reads the
releases when it is built (`website/README.md`, **Releases on the site**).

## Building

`npm run compile` builds main, the preload and the renderer, then runs electron-builder
(`electron-builder.yml`) for the platform it runs on, into `release/`. Each platform must be built on
its own OS: better-sqlite3 is a native module, built (or downloaded prebuilt) for Electron and for the
target's OS and architecture, and macOS signing and notarization need macOS.

| Platform | Build on                     | Output in `release/`                                         | CI                                                     |
| -------- | ---------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Linux    | Linux x64                    | `DevBrain-<version>-x86_64.AppImage`                         | `package_linux` (every push); release: `ubuntu-latest` |
| macOS    | a Mac (Apple Silicon or x64) | `DevBrain-<version>-arm64.dmg`, `DevBrain-<version>-x64.dmg` | release: `macos-latest`                                |
| Windows  | Windows x64                  | `DevBrain-Setup-<version>-x64.exe` (NSIS, per user)          | release: `windows-latest`                              |

On a Mac, one `npm run compile` builds both architectures; electron-builder fetches better-sqlite3
for each.

What the package holds, and why (the comments in `electron-builder.yml` say more):

- the three builds in `dist/`, and `package.json`, in an **asar**;
- of `node_modules`, only what Vite leaves external (`vite/main.config.ts`): better-sqlite3 (with
  `bindings`) and electron-log. Its native module is **unpacked** beside the asar
  (`app.asar.unpacked`), as Electron can't load one from inside it. A new external dependency needs
  its line in `files`, or the packaged app fails to start;
- the **migrations**, as an extra resource (`resources/migrations`), found from
  `process.resourcesPath` (`src/main/runtime/migrations.ts`);
- the **third-party notices**, `resources/THIRD_PARTY_NOTICES.txt`, which Help › Third-Party Notices
  opens (`src/main/runtime/notices.ts`). `npm run build` writes it to `dist/` after the three builds
  (`npm run notices`, `scripts/generate_notices.mts`): each build records the packages it bundled,
  code and assets such as the Inter and Geist Mono fonts (`vite/licenses.ts`), and the script adds
  the packages `files` copies from `node_modules`, then writes each one's version, licence and
  licence texts. Electron's and Chromium's licences ship beside the app already;
- the **icons** from `build/`, drawn from the logomark by `npm run icons`;
- never `.env`: the packaged app has its OAuth client ids inlined at build time instead
  (`vite/main.config.ts`), from `.env` or the build's environment. A release build needs the keys
  in `OAUTH_CLIENT_ENV_KEYS` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) in its environment, or
  Google Calendar can't connect; on CI, the release workflow passes them from the `release`
  environment's secrets. CI's `package_linux` builds without them.

A build that will be released sets **`DEVBRAIN_RELEASE=1`**:

```bash
DEVBRAIN_RELEASE=1 npm run compile
```

With it, the main build fails at once, naming each key in `OAUTH_CLIENT_ENV_KEYS` that is empty or
unset (`assertReleaseOAuthClients` in `src/main/core/integrations/providers/oauth-env.ts`), rather
than package an app whose Google Calendar offers no way to connect. Without it (CI's
`package_linux`, packaging locally to try a build) the keys may be missing and the build goes on.
The release workflow sets it beside the keys, for a dry run too.

Electron's **fuses** are flipped in the packaged binary: it can't run as plain Node, ignores
`NODE_OPTIONS` and `--inspect`, loads the app only from its asar, and on macOS and Windows checks the
asar against a hash built into the app. The window keeps its hardening (`sandbox`,
`contextIsolation`, no `nodeIntegration`, the page's CSP; `docs/security/untrusted-content.md`).

The AppImage starts through electron-builder's `AppRun`, which adds `--no-sandbox` when the system
gives no unprivileged user namespaces (Ubuntu 24.04 and later restrict them with AppArmor), as
Chromium's sandbox can't start there from an AppImage. The page is still sandboxed in Electron's
sense (no Node in the page or the preload), without the OS sandbox around the renderer. A `.deb`
target, whose `chrome-sandbox` helper can be installed setuid, would keep it; that's a later choice.

## Checking a build

Nothing launches the packaged app automatically yet. Before releasing a build, install it on its
platform and check by hand that:

- it opens to onboarding on a first run, with no error dialog;
- creating a workspace works (this loads better-sqlite3 and runs the shipped migrations), and a task
  you add shows up on the Tasks page;
- the text is in Inter, not a fallback font;
- on Linux, `release/linux-unpacked/devbrain` runs as well as the AppImage.
- Help → Third-Party Notices opens the notices file, which lists Inter and Geist Mono among the rest.
- Help → Show Log File shows `main.log` in the platform's logs folder (`~/Library/Logs/DevBrain`,
  `%APPDATA%\DevBrain\logs`, `~/.config/DevBrain/logs`); attach it to a bug report.
- About DevBrain and Settings › Data & storage show the version being released, and Help → Check for
  Updates… opens the download page in the browser.

## The release workflow

`.github/workflows/release.yml` runs on a pushed `v*` tag, or by hand (Actions › Release › Run
workflow) as a dry run:

- `package` builds on `ubuntu-latest`, `macos-latest` (both architectures, in one build) and
  `windows-latest`: `npm ci`, then `DEVBRAIN_RELEASE=1 npm run compile`, which writes the
  third-party notices too. It runs in the `release` environment, whose secrets it reads, and
  uploads each platform's installers. No cache is used: a release is built from a clean install.
- `checksums` writes `SHA256SUMS.txt` over the four installers and uploads them with it as the
  `release` artifact. A dry run ends here: its installers are that artifact, on the run's page.
- `release` (a tag push only, the one job that can write to the repository) creates a **draft**
  release for the tag with the installers and `SHA256SUMS.txt`. Run again for the same tag, it
  replaces the draft's files, and fails if the release is already published. electron-builder
  itself publishes nothing (`publish: null`).

To check a download: `sha256sum -c SHA256SUMS.txt --ignore-missing` beside it (on macOS,
`shasum -a 256 -c`).

What the repository's owner sets up once, in Settings › Environments:

- an environment named **`release`**, with required reviewers if each run should wait for an
  approval, and deployment branches and tags limited to `v*` tags (and `main`, for dry runs);
- its secrets: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (required: without them the build
  fails), and the signing secrets below once they exist. A signing secret that isn't set is left
  out of the build's environment, and the build goes on unsigned with a warning.

## Signing

electron-builder signs when it finds the credentials in the environment, and builds unsigned (with a
warning) when it doesn't. None are set up yet. Keep them out of the repository: on GitHub Actions, as
secrets of the `release` environment (above), which only the release workflow's `package` job reads,
each platform getting only its own.

**macOS** (Developer ID, then notarization; both needed for Gatekeeper to open a downloaded app):

| Variable                                                | What                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `CSC_LINK`                                              | the Developer ID Application certificate and key, a base64 `.p12` (or a path) |
| `CSC_KEY_PASSWORD`                                      | its password                                                                  |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | an App Store Connect API key for notarization (the `.p8` as a path)           |

As secrets, `CSC_LINK` is the base64 of the `.p12` and `APPLE_API_KEY` the contents of the `.p8`:
the workflow writes it to a file and passes that path. It notarizes only when the certificate and
all three `APPLE_API_*` secrets are set.

electron-builder notarizes once the `APPLE_API_*` variables are set (Apple ID with an app-specific
password, `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID`, works too, but an API key is the
safer choice). The app is built with the hardened runtime, which notarization requires, and
electron-builder's default entitlements. Needs: an Apple Developer Program membership and a Mac.

**Windows** (Authenticode; without it SmartScreen warns on every download until the file gains a
reputation): code-signing certificates are now issued only on hardware or cloud keys, so a `.pfx`
in `WIN_CSC_LINK` is rarely an option. The likely route is Azure Trusted Signing: add
`win.azureSignOptions` (`publisherName`, `endpoint`, `certificateProfileName`, `codeSigningAccountName`)
to `electron-builder.yml`, and give the build `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and
`AZURE_CLIENT_SECRET`. Needs: an Azure Trusted Signing account with a verified publisher identity,
and a Windows build machine (the workflow's `windows-latest`). The workflow already passes the three
`AZURE_*` secrets to the Windows build when they are set; once the account exists, add the four
`win.azureSignOptions` values from it (they aren't secret) in the same change as the secrets. Until
then the installer is unsigned.

**Linux**: AppImages aren't signed by convention; the release's `SHA256SUMS.txt` holds its checksum,
with the other installers'.

## Not automated yet

- Checking a build: nothing launches the packaged app automatically; check each installer by hand
  (above) before publishing the draft.
- Signing and notarization: no credentials exist yet (above). The workflow builds unsigned until
  they do.
- Tagging (`npm version`), release notes and publishing the draft: by hand.
- Rebuilding the website after a release: by hand (`website/README.md`).
- Updates: none (below). Users install each version over the last.

## Publishing and auto-update

There is no auto-update, and `publish: null` keeps electron-builder from guessing a target (it
would otherwise pick GitHub releases from the repository, and try to publish when CI builds a tag).
Until there is, **Help › Check for Updates…** (and Check for Updates in Settings › Data & storage)
opens the website's download page (`DOWNLOAD_PAGE_URL`, `src/common/links.ts`) in the browser; the
app itself makes no request, as the privacy policy says. An updater that checks in the background
would change that, and the privacy policy with it.
Auto-update needs a publish target chosen first; the options:

- **GitHub Releases** with `electron-updater`: `publish: github`, a `GH_TOKEN` on the release job,
  and the app checking on start. Free, and the usual choice for a public repository; a private
  repository needs a token in the app, so it suits public releases only.
- **A static host** (S3, R2, any HTTPS server) with `electron-updater`'s `generic` or `s3`
  provider: electron-builder uploads the installers and `latest*.yml`, the app reads them. Works for
  private builds; costs the hosting.
- **update.electronjs.org** (Electron's free update service, through `update-electron-app`): for
  public GitHub repositories, macOS and Windows only, and it needs signed builds.

Whichever it is, it needs: the `zip` target beside `dmg` on macOS (Squirrel.Mac updates from a zip),
signed builds on macOS (an unsigned app can't update itself), the `publish` setting, a token for the
release job, and code in main to check for and apply updates.
