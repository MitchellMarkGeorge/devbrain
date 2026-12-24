# SyncStatus

The sync line in the sidebar's footer row, after Trash, Settings and Help, **shown only while a sync needs attention**: a sync that went well says nothing, and the row keeps only its actions. A 16px icon and a 12px `muted-foreground` line, 6px apart, 6px/8px padding (2px tighter than the items; 4px on the right of "Sync failed", which its Retry follows, so it fits whole with about 5px to spare), a capsule like every control in the sidebar. It takes the room the footer's actions leave (about 134px), so each state has a short form, and a line that still doesn't fit ends in an ellipsis rather than wrapping. Clicking the line opens Integrations.

- **synced:** nothing is drawn.
- **syncing:** a 16px `Spinner` (`ui/Spinner`: a faint ring with a quarter in the line's colour, turning once every `duration-spin`, still under reduced motion), "Syncing…".
- **error:** `circle-alert` and "Sync failed" in `danger`, then Retry (`sync.now`) as an xs muted icon button (`rotate-cw`, drawn at 16px to match the line's icon) right after the text, named "Retry sync" in its tooltip.
- **signed-out:** an account needs signing in again (the integration is `needs_reauth`): `SignIn` and "Signed out" in `date-today` amber, as Integrations draws the same account, with no Retry (syncing again can't help; Reconnect can). Its tooltip says "An account needs you to sign in again. Reconnect it in Integrations", and the line opens that provider's page (Integrations' index when more than one is signed out). A failure elsewhere outranks it: then the line is **error**.
- **rate-limited:** `clock` in `date-today`, "Paused", then "9:15 AM" 6px after it in `muted-foreground` (no separator); its tooltip says "Syncing resumes at 9:15 AM".
- **offline:** `wifi-off`, "Offline"; its tooltip says "Syncing resumes when you reconnect".
- **off:** an integration is set up but nothing syncs (every integration is turned off, or every source of those that are on): `cloud-off` and "Sync off", in `muted-foreground`; its tooltip says "Syncing is turned off. Turn it back on in Integrations".
- **none:** no integration is set up: `plug` and "Set up sync", in `muted-foreground`, an invitation. Its tooltip says what syncing brings ("Sync tasks and events from your tools").

Off and none are quieter than the states that report on syncing, as nothing is going wrong. Clicking either opens Integrations, as the other states do. The sidebar shows nothing until `sync.status` first answers, so a workspace that syncs never flashes either.

Tooltips open above, as the line sits at the window's bottom.

**Motion:** the line's fill changes in `duration-fast` on hover; Syncing's `Spinner` turns, and stands still under reduced motion (its `duration-spin` is 0ms there) (the `ReducedMotion` story, Storybook's Motion toolbar).

**Base UI:** No Base UI part: buttons; `role="status"` announces changes.
