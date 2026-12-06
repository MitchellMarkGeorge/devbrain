# SyncedBadge

Where a synced task or event comes from, on the links line of its page: the provider's 16px mark, then its name ("Linear", "Google Calendar") and, 6px after it in normal-weight `subtle-foreground`, its key or calendar (`detail`: "ENG-124", "Engineering"), with no separator. Not interactive. A sheet uses the `SourcePill` under its title instead, as rows do.

- **`synced`**: an outlined pill (24px, `border` outline, no fill, 4px in on the left and 8px on the right) with the label in 12px medium `foreground`.
- **`detached`**: quiet text, "Detached from Linear" (and its key, still a step quieter) in `muted-foreground` with the mark at half strength, for a local copy that still remembers its source.

Rows and board cards use the smaller `SourcePill` (the key alone) instead. `ProviderLogo` draws Linear and GitHub; pass `logo` for another provider, such as Google Calendar's `<GoogleCalendarLogo size={16} />`.
