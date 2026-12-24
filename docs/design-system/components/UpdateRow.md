# UpdateRow

The first row of Settings' Updates group: the version running, where an update is, and the one thing to do about it. A `SettingsRow` (put it in a `SettingsGroup`): "DevBrain 1.2.0" as its label, the state in words under it, its control at the end. **Not in the app yet:** `docs/updates.md` is the proposal.

| `state`                | Under the version                                                                  | Control                                        |
| ---------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------- |
| `idle`                 | "You have the latest version. Checked 2h ago." (or "Not checked for updates yet.") | Check for updates                              |
| `checking`             | "Checking for updates…"                                                            | Check for updates, disabled                    |
| `available`, `app`     | "Version 1.3.0 is available."                                                      | What's new, Download                           |
| `available`, `browser` | the same                                                                           | What's new, Get the update (opens the browser) |
| `downloading`          | "Downloading version 1.3.0…"                                                       | a 120px `Progress` and "45%"                   |
| `ready`                | "Version 1.3.0 is ready. It installs when you restart or quit."                    | What's new, Restart to update (`primary`)      |
| `restarting`           | "Restarting to install version 1.3.0…"                                             | the same, Restart disabled                     |
| `failed`, `check`      | "Couldn't check for updates. Check your connection."                               | Try again                                      |
| `failed`, `download`   | "Couldn't download version 1.3.0."                                                 | Try again                                      |
| `failed`, `install`    | "Couldn't install version 1.3.0. Install it from the download page."               | Get the update                                 |

- Every state is one 56px row, so nothing moves as an update goes from found to ready.
- A failure takes no red: DevBrain works as it did, and the row says what to do.
- The text under the version is a `role="status"`, so a change is announced. The percentage is left out of it, as it would be read at every step; the `Progress` holds it.
- Check for updates and Restart to update stay focusable while disabled, so pressing one doesn't lose focus.

**Motion:** the bar's own (`Progress`): it grows with the download, travels while there is no figure yet, and holds still under reduced motion (story `ReducedMotion`).

**Base UI:** No Base UI part of its own: `Progress` and the buttons are.
