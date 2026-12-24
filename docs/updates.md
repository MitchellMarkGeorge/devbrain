# Updating DevBrain

**A proposal.** The UI below exists as components and stories (Storybook: `Screens/Updates`, `Settings/UpdateRow`, `Shell/Sidebar`). Nothing in main checks for, downloads or installs an update yet.

## Recommendation

`electron-updater` over GitHub Releases, in two steps:

1. **Say there is a new version.** DevBrain reads the latest release, and Settings offers the download page. Needs no signing, so it can ship with the first release.
2. **Install it.** DevBrain downloads the version in the background, then offers a restart, and otherwise installs it on quit. Needs macOS signing, and should wait for Windows signing.

Step 1 matters most for the first release: a version that can't tell people about the next one leaves them on it for good.

## Why electron-updater

|                          | electron-updater                                    | update.electronjs.org                | Electron's autoUpdater alone |
| ------------------------ | --------------------------------------------------- | ------------------------------------ | ---------------------------- |
| macOS                    | yes, signed builds                                  | yes, signed builds                   | yes, signed builds           |
| Windows, our NSIS target | yes                                                 | no: Squirrel.Windows or MSIX instead | no: the same                 |
| Linux AppImage           | yes                                                 | no                                   | no                           |
| Feed                     | files electron-builder makes, on the GitHub release | Electron's server                    | a server of ours             |
| Who sees the requests    | GitHub                                              | Electron's service, and GitHub       | us                           |

The repository is public, so GitHub Releases needs no token in the app, and the website already reads installers from there. It has no releases yet.

## What the person sees

- **Nothing** while DevBrain checks and downloads.
- **A card above the sidebar's footer** once a version is ready (`SidebarUpdate`): Restart, or × to put it away until the next version. A meeting about to start takes the slot first.
- **Settings › Preferences › Updates**: the version running and every state (`UpdateRow`), with an **Update automatically** switch. Step 1 has the row with "Get the update", and the switch reads "Check automatically".
- **Check for Updates…** in the menu (the app menu on macOS, Help elsewhere): opens that group and checks. It needs no workspace, but Settings does; without one, a system dialog gives the answer.
- **What's new** opens the release on GitHub. It isn't drawn in the app: the notes are HTML from the network (`docs/security/untrusted-content.md`), and the website's changelog lags until someone rebuilds it.

Background failures stay quiet: only Settings shows them, and only a check the person asked for is worth a message.

Other places considered for the prompt, both in the stories: a **toast** covers the page until it is dealt with, and `Toast.md` rules it out for a state that lasts; a **footer icon** is easy to miss, and on macOS, where closing the window only hides it, DevBrain can run for weeks without a quit.

## How it fits the code

- `src/main/runtime/updater.ts` holds the state (the `UpdateState` union in `UpdateRow.tsx`, which moves to `@common/types`), wraps `electron-updater`, and sends changes through `ChangeListeners`. It is about the app, not a workspace, so it sits beside `lifecycle.ts`, not in core.
- An `updates` router: `state`, `check`, `download`, `restart`, `openDownloadPage`, `openReleaseNotes`. The last two take no URL from the renderer. An `updates.changed` event carries the state; it changes too often while downloading to refetch each time, so throttle it.
- `settings.general.updateAutomatically`, in the settings file: it is how DevBrain behaves in every workspace.
- Check a little after start, then every few hours, and on resume when the last check is old. Packaged builds only.
- The dismissed version is kept in memory: the next start installs it anyway.

### Restarting needs care

A plain `autoUpdater.quitAndInstall()` would go wrong with DevBrain's own quit handling. This comes from reading `src/main/index.ts`, `lifecycle.ts` and electron-updater 6.8.11, and has not been run:

- **macOS: the window would hide instead of closing.** Electron closes every window before it sends `before-quit`, but the window's `close` handler hides it unless `quitting` is set, which `before-quit` does. The update would stall. Set `quitting` on `before-quit-for-update` as well.
- **Linux: DevBrain might not reopen.** The updater starts the new version before the old one quits. `closeBeforeQuit` holds the quit while the workspace closes, so the new one finds the single instance lock taken and quits.
- **Windows: the installer would start** while the workspace is still closing.

So `restart` should do its own closing, in this order: ask the window to save what is being typed (`useAutosave` waits 500ms), close DevBrain, tell `closeBeforeQuit` it is closed, release the lock (`app.releaseSingleInstanceLock()`), then `quitAndInstall()`. If the install fails after that, DevBrain has no open workspace: relaunch the old version, and show `failed` at `install`.

### Migrations go one way

A workspace opened by a new version can't be opened by an older one. So never offer a downgrade (electron-updater's default), fix a bad release with a newer one, and use a staged rollout (`stagingPercentage` in `latest*.yml`) for a release with a migration. Copying the database before migrating would be a safety net worth having, whatever updates look like.

## What a release needs

- **`publish: github`** in `electron-builder.yml`, and the release job uploading `latest*.yml` and the blockmaps beside the installers. Without `latest-mac.yml` and the rest, every check fails.
- **macOS:** a `zip` target beside `dmg` (electron-updater installs from the zip), and signing: Electron requires it for updates. Both architectures must end up in one `latest-mac.yml`, so build them in one job.
- **The website:** `platformOf` in `website/src/lib/releases.ts` goes by file name; the zips and blockmaps match none of its rules, so nothing changes there.
- **Windows:** signing. Updates install without it, but nothing then checks who made the installer: electron-updater verifies the publisher only when the build names one. Until then the only protection is HTTPS, a checksum from the same release, and the GitHub account.
- **Linux:** the AppImage replaces itself, in a folder the person can write to. Anything else is `available` with `install: 'browser'`.
- `electron-updater` bundled into main by Vite, or listed in `files` if left external.

## Before it ships

- **The privacy policy** says DevBrain "doesn't check for updates in the background or contact any DevBrain server", and `data-and-privacy.md` says the same. Both change in the same pull request: what is asked (GitHub, for the latest release), what GitHub sees (an IP address, as with any request), and how to turn it off. electron-updater keeps a random id for staged rollouts and sends it as `x-user-staging-id`: strip that header, or say so.
- `install.md` ("DevBrain doesn't update itself yet"), `releasing.md`, `docs/security/electron.md` and the settings docs change with it too.
- Test an update from one real build to the next on each platform. `forceDevUpdateConfig` with a `dev-app-update.yml` tests checking and downloading in development, not installing.

## To decide

1. **On by default?** Recommended: yes, with the switch. People stay current, at the cost of the "no background checks" line in the privacy policy. The other choice is to ask during onboarding.
2. **Is "Update automatically" one switch, or two** (check, install)? Recommended: one.
3. **Sign before the first release?** Doing so skips step 1 on macOS and Windows.
