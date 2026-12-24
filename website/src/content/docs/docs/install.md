---
title: Installing DevBrain
description: 'Install DevBrain on macOS (Apple silicon or Intel), Windows or Linux, where it keeps your data, and how to update to a new version.'
---

Get the installer for your computer from the [download page](/download/).

## macOS

DevBrain needs macOS 13 (Ventura) or later.

1. Download the `.dmg` for your Mac: **Apple silicon** for Macs with an M-series chip, **Intel**
   for older ones (Apple menu › About This Mac tells you which).
2. Open it and drag **DevBrain** into **Applications**.
3. Open DevBrain from Applications or Spotlight.

## Windows

DevBrain needs Windows 10 or later, 64-bit.

1. Download `DevBrain-Setup-<version>-x64.exe` and run it.
2. DevBrain installs for your user account only, so it doesn't need an administrator, and opens
   when it's done. Find it again in the Start menu.

To uninstall it, use **Settings › Apps**.

## Linux

DevBrain runs on x64 distributions with glibc 2.34 or later, such as Ubuntu 22.04, Debian 12,
Fedora 35 and their later releases. There are two downloads.

**The `.deb`**, for Debian, Ubuntu and their relatives. It adds DevBrain to your applications menu:

```bash
sudo apt install ./DevBrain-*-amd64.deb
```

**The AppImage**, one file that runs on most distributions and updates itself:

```bash
chmod +x DevBrain-*-x86_64.AppImage
./DevBrain-*-x86_64.AppImage
```

:::note
On Ubuntu 24.04 and later, the system restricts the user namespaces Chromium's sandbox needs, so
the AppImage starts without the operating system's sandbox around its window. The app's own
protections (no Node.js in the page, strict isolation) still apply. The `.deb` keeps the sandbox.
:::

## Where your data lives

DevBrain keeps everything in one folder, `.devbrain` in your home folder: its settings, and a
folder for each [workspace](/docs/workspaces/). Uninstalling DevBrain leaves it in place. See
[Data and privacy](/docs/data-and-privacy/).

## Updating

DevBrain keeps itself up to date. It looks for a new version when it opens and every few hours,
downloads it, and tells you when it's ready. **Restart** installs it; so does the next time you
quit. Your workspaces are kept, and updated for the new version when they open.

- To look now, choose **Check for updates** in [Settings › Preferences](/docs/settings/#preferences),
  or **Check for Updates…** in the menu.
- To stop DevBrain looking by itself, turn off **Update automatically** there.
- The Linux `.deb` doesn't install updates itself. It tells you when a new version is out;
  download it and install it over the old one.

You can always install a new version by hand, over the old one, from the
[download page](/download/).

A workspace opened by a newer DevBrain can't be opened by an older one, so you can't go back a
version once a workspace has been updated. A release's notes say when it updates your workspaces.

## Checking a download

Every release lists the SHA-256 of each file in `SHA256SUMS.txt`, on its GitHub release. To check
a download against it:

```bash
sha256sum --check --ignore-missing SHA256SUMS.txt   # macOS: shasum -a 256 --check --ignore-missing
```
