# SourcePill

Where a synced or detached task comes from and its key, as one pill on the control surface: the provider's logo (`ProviderLogo`, 12px: Linear, GitHub, Google Calendar) and the key in the pill label ("ENG-124"). It replaces the bare key everywhere a task is listed: task rows, board cards, search results and Trash, at 22px (`size="sm"`) in rows and cards and 24px elsewhere. Its mark sits 6px in, a little closer than a glyph. A project from Linear shows one with the provider's name ("Linear") on its row and at the top of its page. On the task page the same information is the `SyncedBadge` ("Linear", then "ENG-124") that leads the links line.

- The key sits in `muted-foreground` like every pill label, and brightens on hover with the rest of the pill (see `EntityPill`).
- Local tasks have no key and no pill.
- **In a sheet** it sits under a synced item's title, the only place the sheet names the source: a task's key, or the provider's name for a Google Calendar event, which has no key. Its hover card says when it was synced and has Open in… and Copy URL.
- **Detached** (`detached`, from `isDetached`): a detached task or project keeps its pill, since it still remembers where it came from, but loosely: its edge is dashed (an outline in `control-edge-hover`, in place of the hairline) and the provider's mark drops to half strength. It stays the size of a synced pill, so rows and cards line up the same. Its tooltip reads "ENG-124, detached" and its accessible name "ENG-124, detached". Its hover card says "Detached from Linear" and "Edits stay in DevBrain" in place of the status in Linear and the sync time, which no longer apply.

**Motion:** `Badge`'s: the hover fades in 100ms and a press scales to 97% in 80ms, none under reduced motion (story `ReducedMotion`).
