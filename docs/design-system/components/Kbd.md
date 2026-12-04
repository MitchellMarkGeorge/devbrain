# Kbd

A keyboard key: Nova's: 20px, `muted` fill, no outline, 6px corners, 4px side padding, 12px regular `muted-foreground` (Figma's `Kbd`, "⌘K"). For help, empty states and tooltips. Write keys as on macOS: a text child is named for the platform, "⌘K" reading "Ctrl+K" on Windows and Linux (`formatKeys`; lone keys and sequences like "g t" stay as written). Write a lone letter in lower case, as the key is typed ("c", "g t"), so it doesn't read as Shift and the letter; a chord's letter is a capital, as the platforms write it ("⌘K", "Ctrl+D").

**Base UI:** No Base UI part: a `kbd` element.
