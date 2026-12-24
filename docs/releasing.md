# Releasing DevBrain

How a version of DevBrain is numbered, built, checked, signed and published, how installed copies
update themselves, and what only the owner can do. Nothing has been released yet: **Before the
first release** lists what is left.

## Releasing a version

On an up-to-date `main`, with CI green:

```bash
npm version minor   # or patch / major / 1.0.0 / 1.1.0-beta.1: updates package.json and
                    # package-lock.json, commits, and tags v<version>
git push --follow-tags
```

The tag starts the **Release** workflow (`.github/workflows/release.yml`), which:

1. checks the tag matches `package.json`;
2. builds the installers on a macOS, a Windows and a Linux runner, signing and notarizing with the
   repository's secrets (**Signing**);
3. starts each packaged app as a first run (`npm run smoke:packaged`), and tests an update between
   two AppImages (`npm run test:update`);
4. collects every file, with `SHA256SUMS.txt`, in a **draft** GitHub release, marked as a
   pre-release when the version has a suffix (`1.1.0-beta.1`).

Then, by hand:

5. open the draft, rewrite its notes (**Release notes**) and download one installer to look at;
6. **Publish** it. From that moment installed copies find it, and the **Website** workflow asks
   Cloudflare Pages to rebuild the site, so the download page and changelog show it.

A draft is invisible to users, to the website and to installed copies, so a release that went
wrong is deleted (with its tag) and made again. A published release is never replaced: fix it with
the next patch version, as installed copies only move forward.

### A dry run

**Actions › Release › Run workflow** on any branch builds, signs (if the secrets are there), checks
and tests everything the same way, and publishes nothing: the installers are the run's artifacts,
kept 14 days. A pull request that changes the packaging (`electron-builder.yml`, `build/`, the
workflow, the Vite configs, the lockfile) runs it too. Use it before the first release, and after
changing anything on this page.

### Release checklist

- [ ] CI is green on `main`, and the website's screenshots and docs are in step with the app
      (`CLAUDE.md`, **Keeping it in step with the app**).
- [ ] The privacy policy covers anything new the app sends or stores.
- [ ] A release with a new migration: its upgrade was tried on a copy of a real workspace.
- [ ] `npm version …`, `git push --follow-tags`, and the Release workflow is green.
- [ ] The draft's summary says each platform was **signed** (the run's summary lists it).
- [ ] The notes are rewritten for users, and keep the "Before you update" line if there is one.
- [ ] One installer was downloaded from the draft and opened on its platform.
- [ ] Published. The website shows it a few minutes later (**Website** workflow).
- [ ] An installed copy of the previous version offers the update (Settings › Preferences ›
      Check for updates).

## Versions

The version is `version` in `package.json`, in [semantic versioning](https://semver.org). It names
the installers, is what the app reports (`app.getVersion()`), and shows in Settings › Preferences
(**Version**), on the splash, in the macOS About panel and as the first line the app logs.

| Change    | When                                                                           | Example |
| --------- | ------------------------------------------------------------------------------ | ------- |
| **patch** | Fixes only. No new feature, and no migration unless the fix needs one.         | `1.0.1` |
| **minor** | New features, changed UI, new settings, migrations. The usual release.         | `1.1.0` |
| **major** | A change users must act on: a workspace format an older version can't be given | `2.0.0` |
|           | back, a dropped platform, a removed feature. Rare.                             |         |

**1.0.0** is the first public release: from it on, a published version is supported by updates,
and every workspace it wrote is opened by every later version. `0.x` versions are development
builds and promise neither.

**Pre-releases** are `X.Y.Z-beta.N` (`1.1.0-beta.1`). They are for trying a release on real
machines before it reaches everyone:

- the workflow marks the GitHub release as a pre-release, and electron-builder writes their update
  index as `beta*.yml` instead of `latest*.yml`;
- a stable copy never sees one: it asks GitHub for the latest release, which is never a
  pre-release;
- a copy that **is** a pre-release follows pre-releases and stable releases, whichever is newer
  (electron-updater's default for a pre-release version), so a beta tester lands on `1.1.0` when
  it ships;
- the website's download page offers stable releases only; the changelog lists both.

There is one channel to choose from, and no setting for it: you join the beta by installing one
from its GitHub release, and leave by installing a stable version. Only `beta` is used as the
suffix (not `alpha` or `rc`), so there is one pre-release channel.

### Versions and workspaces

A workspace's database is migrated forward when a newer DevBrain opens it, and never back
(`src/main/db/migrations`). So:

- **Updating** is always safe to offer: any version opens what any earlier version wrote.
- **Downgrading is not supported** across a migration. An older DevBrain refuses a workspace a
  newer one has migrated (`WorkspaceTooNewError`: "This workspace needs a newer DevBrain"),
  leaving it untouched. It still opens workspaces the newer version never opened.
- The updater never offers an older version (`allowDowngrade` is off), so this only arises when
  someone installs an old version by hand.
- The release's notes say when it migrates: `scripts/release_notes.mjs` adds a "Before you
  update" line to the draft when a migration was added since the last tag. Keep it when editing.
- A release that turns out to be broken is followed by a patch release, never withdrawn in favour
  of the one before it.

## Release notes

The draft starts with what GitHub generates: the pull requests merged since the last tag, under
the "Before you update" line when there is one. Before publishing, rewrite it in the words a user
would use, in the site's voice (`CLAUDE.md`, **Voice**): what is new, what changed, what was fixed,
a few lines each, no pull request numbers. The website's changelog shows the notes as written.

## Building

`npm run compile` builds main, the preload and the renderer (`npm run build`), then runs
electron-builder (`electron-builder.yml`) for the platform it runs on, into `release/`. It never
publishes (`--publish never`). Each platform is built on its own OS: better-sqlite3 is a native
module, and macOS signing and notarization need macOS.

| Platform | Built on               | Output in `release/`                                                 |
| -------- | ---------------------- | -------------------------------------------------------------------- |
| macOS    | `macos-15` (arm64)     | `DevBrain-<version>-arm64.dmg`, `-x64.dmg`, and a `.zip` of each     |
| Windows  | `windows-latest` (x64) | `DevBrain-Setup-<version>-x64.exe` (NSIS, one click, per user)       |
| Linux    | `ubuntu-latest` (x64)  | `DevBrain-<version>-x86_64.AppImage`, `DevBrain-<version>-amd64.deb` |

Beside them: `latest.yml`, `latest-mac.yml`, `latest-linux.yml` (each platform's files, sizes and
SHA-512, which installed copies read) and `.blockmap` files (so an update downloads only the
blocks that changed). All of them go in the release.

`website/src/lib/releases.ts` finds each installer by its file name: a change to `artifactName`
needs one there.

Choices, and what was weighed:

- **One macOS build per architecture**, not a universal one: a universal app is both builds in one
  file, about twice the download for every user and every update. The cost is two entries on the
  download page; the updater picks the right one itself.
- **Windows x64 only.** It runs on Windows on Arm under emulation. An arm64 build would be a third
  installer to sign, test and explain; add it when someone asks.
- **Linux x64, as an AppImage and a `.deb`.** The AppImage runs anywhere and updates itself. The
  `.deb` installs properly on Debian and Ubuntu (menu entry, icons), and keeps Chromium's sandbox
  on Ubuntu 24.04 and later, where an AppImage loses it (below). No `.rpm` yet: Fedora users have
  the AppImage. No arm64 yet: better-sqlite3 ships the binary, so it is a matter of adding
  `arm64` to the Linux targets and an `ubuntu-24.04-arm` job.
- **One click on Windows**, for one user: no administrator prompt and no pages to click through,
  and an update installs the same way, silently. An assisted installer would let a user pick the
  folder, at the cost of those.

What the package holds, and why (the comments in `electron-builder.yml` say more):

- the three builds in `dist/`, and `package.json`, in an **asar**;
- of `node_modules`, only what Vite leaves external and the app needs at runtime
  (`vite/main.config.ts`): better-sqlite3 and electron-log. better-sqlite3 is built on Node-API,
  so the prebuilt binary in its npm package loads in Electron as it is, and nothing is rebuilt
  (`npmRebuild: false`). Only the target's binary is packaged, **unpacked** beside the asar. A new
  external dependency needs its line in `files`, or the packaged app fails to start; the smoke
  test catches it;
- the **migrations** (the SQL and its journal, not drizzle-kit's snapshots), as a resource;
- **THIRD-PARTY-NOTICES.txt**: the licence of every package bundled into the app, written by
  `npm run notices` from what each build actually bundled (`vite/bundled-packages.ts`). Help ›
  Open Source Licenses opens it. Electron's and Chromium's own licences ship beside the app;
- the **icons and artwork** from `build/`, drawn by `npm run icons`;
- never `.env`: the packaged app has its OAuth client ids inlined at build time
  (`vite/main.config.ts`), from the build's environment. A release needs `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET` and `LINEAR_CLIENT_ID` as repository secrets, and the workflow refuses to
  release without them. A dry run builds without, with a warning.

Electron's **fuses** are flipped in the packaged binary: it can't run as plain Node, ignores
`NODE_OPTIONS` and `--inspect`, loads the app only from its asar, and on macOS and Windows checks
the asar against a hash built into the app. The page is served from `devbrainapp://app`, not
`file://`. The window keeps its hardening (`docs/security/electron.md`). Nothing development-only
ships: no dev tools menu (`isPackaged`), no `.env`, no dotenvx, no source maps.

The AppImage starts through electron-builder's `AppRun`, which adds `--no-sandbox` when the system
gives no unprivileged user namespaces (Ubuntu 24.04 and later restrict them with AppArmor), as
Chromium's sandbox can't start there from an AppImage. The page is still sandboxed in Electron's
sense (no Node in the page or the preload), without the OS sandbox around the renderer. The `.deb`
installs `chrome-sandbox` setuid, and keeps it.

### Size

Measured on Linux x64 before and after the first release's size work (`npm run compile`);
Windows and macOS as the workflow's runners build them, where there is no earlier build to compare
with. The Release workflow prints each installer's size in its summary.

| What                            | Before   | After    |
| ------------------------------- | -------- | -------- |
| AppImage                        | 130.3 MB | 102.3 MB |
| `.deb`                          | n/a      | 102.8 MB |
| Windows installer               | n/a      | 106 MB   |
| macOS disk image, Apple silicon | n/a      | 111 MB   |
| macOS disk image, Intel         | n/a      | 114 MB   |
| Installed (Linux, unpacked)     | 301.1 MB | 289.5 MB |
| of which Electron's own binary  | 235.3 MB | 235.3 MB |
| `app.asar`                      | 9.1 MB   | 7.3 MB   |
| main bundle (`dist/main`)       | 4.6 MB   | 3.0 MB   |
| migrations                      | 2.2 MB   | 0.1 MB   |
| Chromium locales                | 8.0 MB   | 0.1 MB   |

Where it went: `compression: maximum` (most of the installer's drop); English only of Chromium's
55 locales (`electronLanguages`; the app's own text is English); the migrations without
drizzle-kit's snapshots; the main bundle without dotenvx and what it pulls in, which only
development uses (`loadDevelopmentEnv`), a saving of 2.2 MB that the updater then takes 0.5 MB
of; no `.woff` copies of the fonts; no elevation helper in the
per-user Windows installer.

What is left is Electron: its binary, `resources.pak` and ICU data are 260 MB of the 289 MB
installed, and nothing in the app's control short of another runtime. The renderer is one 3.1 MB
script (0.95 MB gzipped); its largest parts are Base UI (13%), the app's own features and
components (19%), FullCalendar (8%) and highlight.js's common languages (5%). It isn't split, on
purpose: it loads from disk, where splitting adds work rather than saving a download
(`vite/router-generator.ts`). The main bundle is not minified, so a stack trace in a user's log
reads as the source does; minifying it would save about 0.2 MB of the installer.

## Checking a build

Automatically, in the Release workflow and locally:

- **`npm run smoke:packaged`** (after `npm run compile`) starts the packaged app as a first run
  and checks what only the package can get wrong: the page is served from the app's scheme out of
  the asar, it draws in Inter, creating a workspace works (the native module loaded, and every
  shipped migration ran), and Settings shows the version. It runs on all three platforms in the
  workflow, and on Linux in CI's `package_linux`. The packaged app's fuses refuse `--inspect`, so
  it is driven through Chromium's remote debugging port rather than Playwright's Electron support;
  the end-to-end tests (`docs/testing.md`) cover the app's behaviour, on the built app.
- **`npm run test:update`** (Linux) tests an update end to end: **Testing an update**, below.

By hand, before publishing a draft, on at least the platform you use:

- it installs: the disk image shows DevBrain, the arrow and Applications; the Windows installer
  runs without an administrator prompt and starts DevBrain; the `.deb` adds a menu entry with the
  icon;
- it opens without a Gatekeeper or SmartScreen warning (a signed release);
- Help › Show Log File shows `main.log` in the platform's logs folder (`~/Library/Logs/DevBrain`,
  `%APPDATA%\DevBrain\logs`, `~/.config/DevBrain/logs`), starting with the version.

## Updates

Installed copies update themselves from this repository's GitHub releases, with
[electron-updater](https://www.electron.build/auto-update) (`src/main/runtime/updates`).

**Why this.** The releases are already on GitHub, it is free, and it covers every format DevBrain
ships. The alternatives: Electron's own `autoUpdater` with update.electronjs.org covers neither
Linux nor an NSIS installer; a static host (S3, R2) with electron-updater's `generic` provider
works the same way but costs hosting, and is worth it only if the releases ever move off GitHub
(change `publish` in `electron-builder.yml`; nothing in the app's code names GitHub).

**What each platform does.**

| Copy              | Finds an update                       | Installs it                                                  |
| ----------------- | ------------------------------------- | ------------------------------------------------------------ |
| macOS (dmg)       | `latest-mac.yml`, the zip of its arch | Squirrel.Mac swaps the app. Needs a **signed** app.          |
| Windows (NSIS)    | `latest.yml`                          | runs the new installer silently, per user, no prompt         |
| Linux AppImage    | `latest-linux.yml`                    | replaces its own file, wherever the user keeps it            |
| Linux `.deb`      | `latest-linux.yml`                    | doesn't: it says a new version is out, and opens the website |
| development build | never looks                           |                                                              |

A `.deb` is installed by the system's package manager as root, which the app can't do without
asking for a password; telling the user is the honest version (`updateMode`).

**When it checks.** Ten seconds after startup, then every four hours while the app stays open
(`UpdateService`), as long as **Update automatically** is on (Settings › Preferences, under All
workspaces; `general.automaticUpdates`, on by default). Off, nothing is checked until the user
chooses **Check for updates** there, or **Check for Updates…** in the menu, which always work.
Without a network connection a scheduled check is skipped.

**What the user sees.** Nothing while it checks and downloads. When the update is ready, a toast
says so once, with **Restart**; Settings › Preferences shows the same on its Version row, with
progress while downloading. If they do nothing, it installs the next time they quit. A failed
background check says nothing and is tried again at the next one; a failed check the user asked for
says why. An update that can't be installed (an unsigned macOS build, a file that fails its
check) offers the download page instead.

**Unsaved work and sync.** Restart to update is a quit: the workspace is closed first
(`beforeInstall` in `src/main/index.ts`, then `closeBeforeQuit`), which waits for a running sync
page to commit and saves the last page. Notes and task fields save as they are typed. An event
being edited in a sheet is a draft until Save and is lost on any quit, this one included; the
restart is the user's own click, so it is treated as a quit they chose.

**What is verified.** The download's SHA-512 against the release's index, on every platform. On
Windows, also that the installer is signed by the same publisher as the running copy
(`publisherName`, written into the app by a signed build). On macOS, Squirrel refuses an update
whose code signature doesn't match the running app's. The index itself is fetched over HTTPS from
GitHub; whoever can publish a release on this repository can ship an update, so the repository's
access is the root of trust.

**What is sent.** A request to `github.com` for the latest release and its index, then the
download from GitHub's file servers. No account, no identifier: electron-updater's per-copy id
(`x-user-staging-id`) is replaced with a fixed value (`ANONYMOUS_HEADERS`). The privacy policy
(`website/src/pages/privacy.md`, **Updates**) says so; change both together.

### Testing an update

`npm run test:update` (Linux; `xvfb-run -a` without a display) packages the app twice as an
AppImage, as `9.0.0` and `9.0.1`, both reading their updates from a server it starts on this
machine; serves the newer; starts the older; and checks that it finds the update, downloads and
verifies it, says so, and that **Restart to update** replaces the AppImage and starts `9.0.1` on
the same DevBrain folder. Everything but the release host is as shipped. The Release workflow
runs it on every release and dry run.

It doesn't cover macOS and Windows, which can only be tried with real, signed builds: publish a
`1.0.0-beta.1` and a `1.0.0-beta.2` and update one from the other on each (**Before the first
release**).

## Crash and error reports

There are none, by design: DevBrain is local and private, and sends nothing about how it is used
or how it fails. Electron's crash reporter is never started, so a crash uploads nothing. What a
user has to go on is the log (`main.log`, Help › Show Log File), which starts with the version
and holds every error main and the window logged, without the contents of their work; a bug
report attaches it by hand.

If that proves too little once people use it, the next step to propose is still not telemetry:
an error dialog with **Copy details** and a link to a pre-filled GitHub issue, which sends
nothing until the user does.

## Signing

electron-builder signs when it finds the credentials in the environment. The Release workflow
takes them from repository secrets and exports each only when it exists; a dry run without them
builds unsigned, with a warning. Nothing is ever committed. Keep the secrets to the release jobs:
put them in a GitHub **environment** with the owner as required reviewer if anyone else can push.

### macOS

Developer ID signing and notarization: both are needed for Gatekeeper to open a downloaded app,
and for the app to update itself. The app is built with the hardened runtime and one entitlement,
`com.apple.security.cs.allow-jit` (`build/entitlements.mac.plist`), which V8 needs; it asks for no
camera, microphone, location or Apple Events. A release **fails** without these secrets (set the
repository variable `ALLOW_UNSIGNED_RELEASE` to `true` to release an unsigned beta anyway).

| Secret                     | What it is                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MAC_CERTIFICATE`          | The **Developer ID Application** certificate with its private key, exported as a `.p12`, base64-encoded |
| `MAC_CERTIFICATE_PASSWORD` | The password given when exporting the `.p12`                                                            |
| `APPLE_API_KEY`            | The contents of an App Store Connect API key (`AuthKey_XXXX.p8`), for notarization                      |
| `APPLE_API_KEY_ID`         | That key's Key ID                                                                                       |
| `APPLE_API_ISSUER`         | The Issuer ID shown above the keys list                                                                 |

To get them: join the [Apple Developer Program](https://developer.apple.com/programs/) ($99 a
year). In Xcode (Settings › Accounts › Manage Certificates) or at developer.apple.com, create a
**Developer ID Application** certificate; export it from Keychain Access with its private key as a
`.p12`, and `base64 -i certificate.p12 | pbcopy`. In App Store Connect › Users and Access ›
Integrations › App Store Connect API, create a team key with the **Developer** role and download
the `.p8` (once only).

The workflow checks the result (`codesign --verify`, `spctl --assess`, `stapler validate`).

### Windows

Without a signature, SmartScreen warns before running the installer ("Windows protected your PC")
until the file has been downloaded often enough to earn a reputation, and each new version starts
again. With one, the warning names the publisher, and reputation builds on the publisher's name
across versions. No certificate removes the warning from the first download any more: since 2024
an EV certificate no longer does.

Certificates are issued only on hardware or cloud keys now, so a `.pfx` in a secret is no longer
an option. The choices, as of December 2026:

| Option                                                      | Cost                 | Notes                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Azure Artifact Signing** (was Trusted Signing)            | about $10 a month    | Signs in CI with no hardware. **Check eligibility first**: identity validation has been limited to organizations in the US and Canada with three years of history, with individual sign-up paused. The workflow is wired for it. |
| **SignPath Foundation**                                     | free for open source | DevBrain's MIT licence qualifies. Signs from GitHub Actions; the publisher shown is "SignPath Foundation". Needs an application and their build conditions.                                                                      |
| **Certum Open Source Code Signing**, in the cloud           | about €70 a year     | For an individual. Signs through their SimplySign app, which is awkward to run in CI.                                                                                                                                            |
| **OV or EV certificate** on a cloud HSM (SSL.com, DigiCert) | $250 to $700 a year  | The conventional route, and the most expensive. EV needs a registered company.                                                                                                                                                   |
| **Unsigned**                                                | free                 | Works. SmartScreen warns on every release, and updates aren't checked against a publisher.                                                                                                                                       |

Recommendation: Azure Artifact Signing if the owner is eligible; otherwise apply to SignPath
Foundation; release unsigned on Windows until one is in place rather than hold 1.0 for it.

For Azure, the workflow reads:

| Name                     | Kind     | What it is                                                               |
| ------------------------ | -------- | ------------------------------------------------------------------------ |
| `AZURE_TENANT_ID`        | secret   | The directory (tenant) of the app registration that signs                |
| `AZURE_CLIENT_ID`        | secret   | That app registration's client id                                        |
| `AZURE_CLIENT_SECRET`    | secret   | A client secret of it                                                    |
| `AZURE_SIGNING_ENDPOINT` | variable | The account's region endpoint, e.g. `https://eus.codesigning.azure.net/` |
| `AZURE_SIGNING_ACCOUNT`  | variable | The Artifact Signing account's name                                      |
| `AZURE_SIGNING_PROFILE`  | variable | The certificate profile's name                                           |
| `WINDOWS_PUBLISHER_NAME` | variable | The certificate's subject name, exactly, e.g. `Mitchell Mark-George`     |

To get them: create an Artifact Signing account in the Azure portal, complete identity validation,
and create a **Public Trust** certificate profile. Register an app in Microsoft Entra ID, give it
the **Artifact Signing Certificate Profile Signer** role on the account, and create a client
secret for it. Another provider means replacing the "Set up Windows signing" step
(`win.signtoolOptions` for a certificate, SignPath's action for theirs).

### Linux

Neither format is signed, by convention: an AppImage has no trusted signature scheme, and a `.deb`
is trusted through its repository, which DevBrain doesn't have. Every release carries
`SHA256SUMS.txt`, and the install docs say how to check a download against it.

## The other secrets

| Secret                                                         | For                                                                                                                                                                                                                                             |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LINEAR_CLIENT_ID` | The OAuth clients inlined into the app (`docs/integrations`). Required for a release.                                                                                                                                                           |
| `CLOUDFLARE_PAGES_DEPLOY_HOOK`                                 | The website's rebuild after a release: Cloudflare › the Pages project › Settings › Builds › Deploy hooks › add one for `main`, and paste its URL. Without it the Website workflow warns, and the site is rebuilt by hand (`website/README.md`). |

The draft release is made with the workflow's own `GITHUB_TOKEN`; no personal token is needed.

## Assets

Everything in `build/` is drawn by `npm run icons` (`scripts/generate_icons.mts`) from the
logomark, with Chromium, so nothing is made by hand:

- `icon.icns` (macOS, 16 to 1024 px, on the macOS icon grid), `icon.ico` (Windows, 16 to 256 px)
  and `icon.png`;
- `icons/<size>x<size>.png` (Linux, 16 to 512 px, installed under the icon theme);
- `background.png` and `background@2x.png`: the disk image's window, 540 by 380, with an arrow
  from DevBrain to Applications. Its surface is the middle neutral because Finder draws the icons'
  names itself, black in light mode and white in dark, and both must read on it.

The Windows installer is one click and has no pages, so its only artwork is the icon. What each
platform says about the app (name, copyright, description, category, keywords) is in
`electron-builder.yml` and `package.json`.

## Before the first release

Done and verified: the packaging and its sizes; the update service and its UI; a dry run of the
Release workflow on macOS, Windows and Linux runners, unsigned, with each packaged app passing the
smoke test; and an update end to end on Linux, installed both by quitting and by Restart to
update.

**Only the owner can do:**

1. **Apple.** Join the Developer Program, and add the five macOS secrets (**Signing**).
2. **Windows.** Decide how to sign (**Signing**), and add its secrets and variables, or accept
   unsigned for now.
3. **OAuth clients.** Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `LINEAR_CLIENT_ID`.
4. **Website.** Add `CLOUDFLARE_PAGES_DEPLOY_HOOK`.
5. **Dry run** the Release workflow with the secrets in place, and check its summary says macOS
   was signed and notarized.
6. **Try the updates that can't be tested without signed builds:** release `1.0.0-beta.1`, install
   it on a Mac and on Windows, release `1.0.0-beta.2`, and watch each update itself.
7. **Look at the installers**: the disk image's window in light and dark mode, the Windows
   installer, the `.deb`'s menu entry.
8. Release `1.0.0`.

**Not verified, and why:**

- macOS and Windows **signing and notarization**: need the owner's certificates.
- **Updating on macOS and Windows**: Squirrel.Mac needs a signed app, and the Windows path needs
  two published installers. The service, its UI and the quit are the same code the Linux test
  exercises; the platform's own installer step is what is untested.
- The **disk image's look**: built on the runner, never seen in Finder.
- The app id (`dev.devbrainapp.app`) and name (`DevBrain`) name the app's data, keychain entry and
  installed identity on every platform. They can't change after a release without the OS treating
  the new version as another app.
