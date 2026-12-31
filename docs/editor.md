# Rich text editor

`RichTextEditor` (`src/renderer/editor`) is the one editor for note bodies, task, project and event
descriptions, and read-only synced descriptions. It is built on [TipTap](https://tiptap.dev) v3
(ProseMirror), with a markdown layer of DevBrain's own (`editor/markdown/`, below): markdown in,
markdown out.

```tsx
// in a page: saved as it is typed and following changes from outside (shared/hooks/use-autosave.ts),
// acting in the open workspace through the host the window's root provides
const { initialValue, editor, onChange } = useEditorAutosave(task.description ?? '', (markdown) =>
  ipc.tasks.update.mutate({ id: task.id, description: markdown }),
);
<RichTextEditor
  label="Description"
  initialValue={initialValue}
  ref={editor}
  onChange={onChange}
  ownerId={task.id}
  newTaskOptions={{ projectId: task.projectId }}
  openNewTaskDialog={createTask}
/>;
```

- **Its host.** What the editor can't do itself (`EditorHost` in `editor/types.ts`: "@" search and its Create note,
  opening a pill or a link, Turn into task, "/task") comes from the nearest `EditorHostProvider` (`editor/EditorHostProvider.tsx`), through React context,
  as the date formats do. The workspace's route (`routes/app/$workspaceId/route.tsx`) holds
  the workspace's, `WorkspaceEditorHostProvider` (`shared/components`), around its pages, and
  `useModals` passes it on to the dialogs they open, which are drawn outside them: "@" searches that
  workspace and links open through
  `workspace.openUrl` (`useWorkspaceEditorHost`), and a pill opens its entity where it lives
  (`useOpenEntity`; an event on its day). So every editor acts the same, a page's or a
  design-system component's (`CreateDialogDescription`, `TaskComposer`'s description), and none
  takes the editor as a slot.
- The provider's `host` is one host, or a function making each editor's from the editor's own
  props: `ownerId` (the item whose text it is), `newTaskOptions` (where a task made from it goes)
  and `openNewTaskDialog` (the "/task" opener). The editor calls it again only when those change.
  Turn into task needs an `ownerId`: a create dialog's description has none, as the task would be
  made before the item it belongs in. The "@" menu's Create note needs one too: a dialog can still
  be cancelled, which would leave a note nothing links to.
- Outside a provider an editor has a bare host: "@" finds nothing, a click on a pill or a link does nothing, and there is no Turn into task,
  "/task" or Create note. Storybook wraps every story in a provider over a stand-in workspace
  (`editor/story-host.tsx`, `.storybook/preview.tsx`); the editor's tests wrap the editor in one
  with a fake host.
- **Sizing it.** A page sizes the editor through what the editor offers, never by styling its
  insides (`.ProseMirror`, `[contenteditable]`, its wrappers): such a selector also reaches the
  node views in the text, whose parts are `contenteditable="false"`. The text is at least
  `--editor-min-height` tall (120px if no container sets it), a CSS variable a page sets on its own
  container: 40px in New task and New event, 160px in New project, 0 on the project page in a
  narrow window (the rail is under it). `fill` makes the editor and its text grow to fill a flex
  column's room, so a click anywhere under the text starts typing there (a note's page, the
  project page's description, New project, an expanded New task). `compact` draws a table's controls
  minimal, for a small space.
- **Room around the caret.** When the view scrolls to follow the caret it keeps 72px under it and
  24px above (`CARET_ROOM`, ProseMirror's `scrollThreshold` and `scrollMargin`; its own is 5px), so
  the line being typed at the end of a long note never sits against the window's foot. A note's
  page has 64px under its text (`PageContent`'s document layout) to scroll into.
- **Placeholders.** The caret's block shows one when it is empty: a paragraph the editor's
  `placeholder`, a heading what it is ("Heading 2"). A block inside another (a list item) has none.
- Each entity link is drawn by the editor's `entityPill` prop, a component given
  `{ type, id, label }`. It finds the entity and draws it with the editor's `EditorEntityPill`:
  the current title, or the stored label while it is unknown; a deleted or trashed one keeps its
  label, drawn as missing. The editor sets it on its entity link extension when it is made
  (`EntityLinkView.configure`), so it is read once, like the placeholder. Pages pass
  `WorkspaceEntityPill`; a design-system component that draws an editor (`CreateDialogDescription`,
  `TaskComposer`) takes `entityPill` as a prop and passes it on, and stories pass
  `StoryEntityPill` (`editor/story-host.tsx`). Without one, a pill shows the label stored in the
  markdown.
- `WorkspaceEntityPill` reads its entity with `useEditorEntity` (`shared/hooks`): a `useQuery` on
  `tasks.get`, `projects.get`, `notes.get` or `events.get`, the same cache the entity's own page
  reads. It loads the entity the first time it is drawn, and draws again when core reports it
  changed: TipTap renders node views through portals inside the editor, so a pill is an ordinary
  component under the app's `QueryClientProvider`, re-rendered by its own query.
- `useEditorAutosave` saves 500ms after typing stops, and at once on leaving the page, on the
  window losing focus and when a workspace switch starts. Its save is made with the page's
  client (`useWorkspaceApi`), which names its own workspace, as the URL has moved by then. It loads a change from outside the
  editor into it, and never its own saves coming back (below).
- The editor is **uncontrolled**: `initialValue` is read once, when it is made, and the editor
  holds its text from then on; a later `initialValue` changes nothing. A text from outside (a sync,
  a reattach) is loaded through its handle, its `ref` (`RichTextEditorHandle.load`): it replaces
  the content without counting as an edit, and the next edit starts an undo step of its own. In a
  page, `useEditorAutosave` does this (below). Destructure what the hook returns: React's lint
  takes an object one of whose values is passed as a `ref` for a ref, and refuses to read it
  while rendering.
- `onChange` only fires after an edit, never on load. Opening a note and closing it leaves its
  file alone, and undoing back to the text last loaded sends it exactly as it was stored. After
  an edit it sends the stored text with only the blocks that changed written anew: markdown has
  several spellings for one thing (`* one` and `- one`) and the editor writes only its own, so
  it remembers the text it loaded and where each block of it was read from, and keeps the rest
  as written (see "What a save changes"). `RichTextEditorHandle.markdown()` gives the same text.
- Try it in Storybook (`npm run storybook`, Editor/RichTextEditor): a full note, an empty one,
  a read-only description and untrusted content, each beside the markdown it would save.
- The editor never imports IPC, React Query, the router or the app. It gets what it needs through
  `RichTextEditor`: `entityPill` to draw entity links, and `EditorHost`
  (`types.ts`) for the actions it can't take itself: `searchEntities`, `onOpenEntity` and
  `onOpenUrl`, which the "@" menu and the link click handler call from TipTap and ProseMirror,
  outside React.
- It is drawn by the design system's components (`src/renderer/components`): the blocks by
  `EditorContent`, entity links and images by `EntityPill`, keys by `Kbd`, the `/` menu by
  `SlashMenu`, the `@` menu by `MentionMenu`, the toolbar over a selection by `FormatToolbar`,
  `TurnIntoMenu` and `LinkToolbar`, and the card under a link by `LinkCard`. A change to how any of these look belongs in the
  component and its guide (`docs/design-system/components/`), not here; `RichTextEditor.module.css`
  holds only the editor's own rules: its links, and the box its table controls are drawn over.
- Copy and paste move markdown (`extensions/clipboard.ts`). Copying puts the selection's markdown
  on the clipboard as plain text beside the HTML (inside a code block, the code as it is).
  Pasting plain text that looks like markdown (a heading, a list, a fence, a quote, a table, a
  link, bold or inline code) is read as markdown, a fence alone staying a block wherever it
  lands; several lines pasted into a bulleted, numbered or to-do item are an item each, blank
  lines left out. Other
  text, Shift+⌘V and pastes into code stay text: code or logs pasted as plain text are a
  paragraph per line unless pasted into a code block. From VS Code, a markdown file's text reads
  as markdown and several lines of other code become a code block in its language. Web pages and
  documents paste as TipTap reads their HTML. An image pasted or dropped with no text beside it
  is left out, with a toast ("Images can't be added yet"): the format has none yet. One that
  comes with text or HTML pastes the text. A URL pasted over selected text links the text
  (TipTap's Link).
- Selecting text shows the `FormatToolbar` above it (`FormatBubble.tsx`), centred over what is
  selected on its first line. It never covers selected text: with no room above that line it goes
  under the selection's last one (`bubbleAnchorBox` gives it a box as wide as the first line's
  selected text and as tall as the selection, so TipTap's flip lands under it). The block type opens the
  `TurnIntoMenu`; Bold, Italic, Underline, Strikethrough and Code toggle; Link (⌘K) swaps in the
  `LinkToolbar`, which takes a bare address as https and refuses one `safeExternalUrl` won't open.
  ⌘K with no selection and no link under the caret is left to the app's search. (The editor reads
  ⌘K from the key event, `extensions/editor-host.ts`: bound as `Mod-k` it also took ⌘⇧K, the key
  mark's, since a keymap falls back to the unshifted name.) A markdown link
  typed in the text, `[text](address)`, becomes a link when its `)` is typed (`SafeLink`'s input
  rule), with an address the `LinkToolbar` would take; any other stays as typed.
- A link shows its `LinkCard` under it (`LinkBubble.tsx`) once the pointer has rested on it, or the
  caret in it, for 400ms: the address, with Open link, Copy link, Edit link (the `LinkToolbar`, as
  ⌘K) and Remove link. It is drawn as the `/` and `@` menus are, in the body at `--z-overlay`, so
  it works in a dialog or sheet, and never takes focus. It keeps out of the way of writing: it
  doesn't show while text is selected, a mouse button is down or the link editor is open; a
  change to the text closes it until the pointer next reaches a link or the caret next moves; and
  Escape closes it alone. Open goes through `EditorHost.onOpenUrl` with an address
  `safeExternalUrl` accepts, as ⌘/Ctrl-click does. A read-only editor shows the card on pointing,
  with Open and Copy only, and still opens a link on a plain click.
- A click selects no node it wasn't aimed at (`extensions/editor-host.ts`): ProseMirror would
  select the pill clicked, or on ⌘/Ctrl-click the whole block clicked in (the paragraph around a
  link, or around any text), and leave it drawn selected (a focus ring, an outline).
  ⌘/Ctrl-click places the caret, as a plain click does. The arrow keys still select a pill.
- Turn into task
  (`turn-into-task.ts`) makes a task titled with the selected text and puts a link to it, its
  pill, where the text was: `[Ship the notes](devbrain://task/tsk_…)`. It shows for a selection
  within one block, outside code, when the host can make tasks (`EditorHost.createTask`). The host
  makes it with the settings' default priority and due date, as New task does; a note's editor
  links it to the note (`linkedNoteId`) in the note's project, and a project's or task's
  description puts it in that project. A description in a create dialog (New task, New project, New
  event) has none (it has no `ownerId`): the task would be made at once, before the item it
  belongs in. If the note changes while the
  task is being made, the
  task is kept but the text is left as it is (its place may have moved); if making it fails (a
  toast says so) the text stays. The colour button is left out: text colours are not in the
  note format.
- `/` opens the `SlashMenu`; "Link to note", "Link to task" and "Mention event" open the `@` menu
  for that kind. "Task" opens the New task dialog
  (`EditorHost.openNewTask`), connected to what the editor is for: a note's task is linked to the
  note in its project, a project's or task's description puts it in that project. The rest of the
  line's text, if any, is its title; the `/task` is removed and the text left as it is: nothing is
  linked in the note. A page passes the dialog to its editor
  (`RichTextEditor`'s `openNewTaskDialog`, the tasks feature's `useCreateTask()`, which
  `shared` doesn't import); without it the menu has no Task. `@` searches
  tasks, notes and events, as the `MentionMenu` shows them (a project link in a note still reads
  as a pill), leaving out the item whose text it is (`RichTextEditor`'s `ownerId`):
  nothing mentions itself, and core ignores such a link if one is pasted in. Before a query the
  `@` menu says what to type ("Type to search tasks, notes and events", or the one kind the slash
  menu opened it for); with nothing found it stays open and says so ("Nothing matches", "No notes
  match"). It closes, leaving the text as prose, on a space straight after the `@` ("@ noon") and on
  a space after a query that found nothing ("@zzz "), and stays closed while that text is typed on.
  Where the host can make a note (`EditorHost.createNote`) and notes are searched, a last row,
  Create note "<query>", is offered once the search has answered, under the matches or alone; the
  first match is highlighted, so Enter makes a note only when nothing matches or the row was
  chosen. Picking it closes the menu, makes the note through the host (the app: `notes.create`, in
  the project the editor's `newTaskOptions` names) and puts its pill where the `@query` was
  (`createNoteFromMention`, `suggestion/entity-menu.tsx`). As Turn into task: if the text changes
  while the note is being made the note is kept and the text left as it is, and if making it fails
  (a toast says so) the text stays. There a query may have spaces ("@New idea"), so a space
  doesn't close the menu after one that found nothing: Escape or a press outside does. A create
  dialog's description has no such row (no `ownerId`), nor do "Link to task" and "Mention event".
  The `/` and `@` menus
  are drawn in a `SuggestionPopup` (`suggestion.tsx`), a Base UI popover like every other popup in
  the app: in the body, at `--z-overlay`, so above any dialog or sheet the editor is in (a menu
  under a modal dialog's backdrop could not be clicked, and a click there would close the dialog).
  Nothing about where the editor is matters to it. A press outside the menu and the text closes
  it, as TipTap's own did. Escape with a menu open closes the menu and stops there: TipTap has
  closed it by the time a dialog or sheet around the editor hears the key, which would close
  that too. `e2e/flows/projects.spec.ts` covers both in New project.
- A table has controls around it while you work in it (`TableControls.tsx`, drawn on a layer
  over the editor, so they scroll with it): a `TableHandle` on the edge of the column and row
  under the pointer or the caret (click for its `TableMenu`, drag to move it), a
  `TableInsertButton` near the line between two columns or rows, `TableAddButton` bars under and
  beside it, the `TableToolbar` under its bottom right corner (Header row, its size, Copy as
  Markdown, Delete table) and the `TableCellToolbar` over a block of cells selected by dragging.
  What they do is in `table-commands.ts`, each change one transaction so ⌘Z undoes it whole;
  none of them toasts, as the change is in front of the caret (`Toast.md`, "When to toast"). The
  table keys and the red tint over the cells a delete would remove are
  `extensions/table-controls.ts`: ↵ goes to the cell below (a new row under the last), ⌘↵
  inserts a row below, ⌘⌥←/→ a column, and ⌥⇧ with an arrow moves the row or column. They offer only what a Markdown table holds: the first row as
  the only header row (nothing is inserted or moved above it), one alignment a column, set on
  every cell of it, and no merged cells, colours or widths. The slash menu's Table picks a size
  (`TableSizePicker`), and is left out in a cell, as a table can't hold another. A read-only
  editor (a synced or trashed task's description) draws none of the controls. How the
  controls are drawn is under "Table controls", below.
- **Writing keys.** A node's own are on its extension, each extending TipTap's and keeping its
  keys: the heading's in `extensions/heading.ts`, the lists' in `extensions/lists.ts`, the code
  block's in `extensions/code-block.ts` (`DocumentCodeBlock`, listed after the lists and the table
  in `createDocumentExtensions`: a later extension's keys are tried first, so Tab in code inside a
  to-do indents the code). Those of no one node (Tab staying in the text, ↑ above a first block,
  moving blocks, wrapping a selection) are `extensions/writing-keys.ts`, which `RichTextEditor`
  registers after the menus and which stands aside while a `/` or `@` menu is open.
  - ⌫ at the start of a heading makes it a paragraph. A list item, a to-do, a quote and a callout
    already unwrap there (TipTap's list keymap and ProseMirror's lift), a nested item outdenting
    first.
  - Tab never leaves the text: in a code block it indents the caret's line or every selected line
    by two spaces (⇧Tab outdents), in a list it sinks the item and in a table it goes to the next
    cell, as before, and anywhere else it does nothing. The keyboard's ways out are ⇧Tab (outside
    a list, a table and a code block) and Tab in an editor with nothing written, so Tab still
    walks past an empty description in a dialog.
  - `[ ] `, `[x] ` or `[] ` at the start of a bullet item turns that item into a to-do, so
    `- [ ] ` typed in full works (the `- ` has made a bullet by then); the bullets before and
    after stay bullets, and a to-do list beside it is joined. `1) ` starts a numbered list as
    `1. ` does (written `1.`).
  - A language's name or alias typed as the only text of a code block just opened, then ↵, sets
    the block's language: ` ```ts ↵ `. Only ↵ does it, not a space (`go run` is code), only for a
    language the label's menu offers, and only while the caret has not left the new block.
  - ↑ on the first line of a document that starts with a callout, a quote, a code block or a
    collapsible section makes an empty paragraph above it. → at the end of a last code block
    leaves it as ↓ does. ⌘A in a code block selects the code, and the document on a second press.
  - ⌘↵ in a to-do ticks or unticks it (in a table's cell it still inserts a row, in a code block
    it still leaves the block, elsewhere it is still a line break).
  - ⌥↑ and ⌥↓ move the caret's block, or every block the selection touches, among its siblings: a
    paragraph in the document or its callout, a list item in its list (never out of it). Blocks
    that are all their list, quote or callout holds move that instead. The table keeps ⌥⇧ with an
    arrow for its rows and columns.
  - `` ` ``, `*`, `_` or `[` typed over selected text wraps it instead of replacing it: code;
    emphasis, counting as markdown's stars do (italic, then bold, then both, then none); and the
    link editor. In a code block, and over inline code, the character replaces the selection as
    any other does.

## Table controls

The controls around a table are not part of the table: TipTap draws it as it always does
(`div.tableWrapper > table`), and `TableControls.tsx` draws React components on a layer over the
editor, placed by measuring the table's DOM.

**The layer.** `RichTextEditor` renders `TableControls` beside TipTap's content, inside the same
`EditorContent` (`position: relative`), while the editor can be edited. It renders one `div`,
`position: absolute; inset: 0; pointer-events: none`, so clicks reach the text through it; each
control in it takes `pointer-events: auto`. Being inside the editor's box, it scrolls with the
text and needs no repositioning on scroll.

**Which table and cell.** It holds what the pointer is over (`hover`: the table's position, a
row and a column), the open menu and a drag.

- It listens for `pointermove` on the whole document, at most once a frame, not on the editor:
  the handles sit outside the table, and leaving the text for one isn't leaving the table. It
  walks the document's tables, finds each one's DOM (`editor.view.nodeDOM(pos)`), and takes the
  one whose box, plus room for the handles and the table bar, holds the pointer. The row and
  column come from the pointer against the rows' and cells' boxes.
- That goes by position alone, so a move counts only when the element under the pointer is in the
  editor's area (its text or its controls) or holds it (the page around the table): anything else
  there, such as ⌘K, a dialog, a sheet, a menu or a toast, is drawn over the table and covers it
  (`reaches`).
- While the editor has focus, the table the selection is in counts too (`tableAround` and
  `selectedCell`, `table-commands.ts`), so the handles follow the caret.
- It draws again on every transaction, on focus and blur, and when the editor's size changes (a
  `ResizeObserver`), so an edit that moves the table moves its controls.

**Placing them.** `measure()` reads the boxes of the table, its rows and its first row's cells,
relative to the layer, and each control is placed by `left` and `top`: the column handle centred
over its column, 18px above the table; the row handle 18px left of it, centred on its row; the
"+" on the line nearest the pointer in the handles' strip; the add bars under and right of the
table; the `TableToolbar` under the table's bottom right corner, 4px clear of the add bar, moved
left by its own width (above, it covered whatever sat over the table: the properties of a page or
dialog whose text starts with a table); the `TableCellToolbar` centred over the selected cells
(under them when they start at the first row; a block from the first row to the last is whole
columns, which have none, so it never meets the table's bar). The pointer counts as over the
table 28px above and left of it, for the handles, and 56px under it, for the bar. The parts are
the design system's (`TableHandle`, `TableToolbar` and the rest): they draw, and `TableControls`
decides where they go and what they do. The row and column menu's `DropdownMenu` is always
mounted and only its `open` changes, so it arrives as every menu does; it leaves at once.

**Minimal, in a small space.** `RichTextEditor`'s `compact` (New task collapsed, New event) draws
the controls minimal: only the two handles, centred on the table's top and left edges (7px out
rather than 18px), and the `TableCellToolbar`. No "+", add bars or `TableToolbar`, which go outside
the table where a compact dialog's 16px margins have no room for them (they were cut off, and
made the dialog scroll sideways). The handles' menus still insert, move, duplicate and delete;
Expand (New task) gives the full controls.

**Menus.** The column and row menu is a Base UI menu, portalled to the end of the page. It is
controlled (`open`, `onOpenChange`) rather than opened by a trigger, since the handle also drags,
and placed against the handle through `DropdownMenuContent`'s `anchor`. Opening it selects the
column or row (a `CellSelection`, tinted as dragged cells are); closing it having done nothing
puts the selection back.

**The one thing drawn in the table.** The red tint over the cells a delete would remove has to
sit on those cells, so it is a ProseMirror decoration: pointing at a delete calls
`setTableDanger()`, which keeps the cells in the `tableControls` plugin's state
(`extensions/table-controls.ts`); the plugin gives them `tableCellDanger`, which `EditorContent`
tints. Any change to the document clears it.

**Why not a node view.** A table node view would put the controls in the table's own DOM, but
means writing the table's view by hand and keeping it in step with prosemirror-tables' handling
of cells. The layer leaves the table's DOM and its markdown alone; what it costs is measuring the
layout, which is why it measures again on every transaction and resize.

## Saves, and changes from outside

The editor reads its text from the query the page already has (a task's `tasks.get`, an event's
`events.get`, a note's `notes.readContent`) and passes it to `useEditorAutosave` as `remote`. That
text changes for two reasons: a change from outside the editor (a sync, a reattach), which the
editor must show, and the editor's own saves. A save makes core report its entity changed, so
`tasks.get` is refetched, and by the time an answer arrives more may have been typed: loading an
older text would put it back.

So the editor's own save never reaches the hook as a text it has to recognise:

- **A save writes its text into the cache before it is sent** (`writeSaveToCache`): into the cached
  task, project or event as its `description`, as it will be stored (a blank one as none), or as
  the note's markdown. `remote` becomes the text the editor holds, and the entity opened again
  shows it at once.
- **The same call cancels a read of that query on its way,** whose answer would be older than the
  save. Main answers calls in the order they were sent and writes rows synchronously, so every
  read that does land was sent after the latest save: it holds that save's text, or a change made
  from outside since. The save's own refetch still runs, for the entity's other fields, the lists,
  previews and search; its `description` is the string the cache already has, so the editor sees
  no change.
- **The hook loads `remote` when it changes to a text the editor would not save itself**
  (`markdown()`), through the editor's handle (`load`). Reattaching a task after an edit restores
  Linear's description, though it is the very text the editor opened with. Two blank texts are the
  same text, however each is stored.
- **A change from outside while a change is waiting for its save loses to that save**, which is
  written over it: nothing is loaded while the autosave is pending.
- **A save whose text the cache already holds is skipped:** a change typed and undone, or an edit
  the markdown writes no differently.
- **A failed save leaves the editor as typed**, under the toast that says so, and the cache with
  it. Nothing retries by itself: the next edit saves again. The entity's next read (the page
  opened again, or anything else changing it) shows what is stored. Before, a description's
  failed save put the stored text back over what was typed at once, and a note's did not.
- **A note's markdown is never refetched by a save.** `notes.readContent` reads no entity
  ([`ENTITIES_READ_BY_ROUTE`](../src/renderer/ipc/query-invalidator.ts)): the note's editor is the
  only thing that rewrites an existing note's markdown (sync and reattach write tasks, projects
  and events; a rename only rewrites the file's front matter; imports and duplicates make new
  notes), so a save never reads the file back (`noteContentQuery`, never stale). Anything that
  comes to rewrite a note's markdown from outside (a file watcher) must make that query refetch.
- **A recurring event's description is saved on leaving the editor**, through the question of
  which occurrences, and never by the hook. Saved to the series, it comes back as the text the
  editor holds; saved to one occurrence or the following ones, the sheet moves to that row.
- A note file edited on disk by another app is not followed: nothing watches the files.

The hook holds no state of its own beyond the autosave's pending change. What it needs from a
caller is that `save` goes through `writeSaveToCache` on the query `remote` is read from; a `remote`
taken from another query (a list's row) would bring the editor's saves back as changes from outside.

### Why not through IPC

Three other ways to keep a save from resetting the editor were weighed
([ipc/design.md](ipc/design.md)):

- **The change tracker saying which window or call made a change.** The renderer already knows:
  a call's own changes come back in its response. Skipping the editor's query for them would
  leave the entity's other fields (`updatedAt`) stale, and a read caused by anything else could
  still land with an older text, so the hook would keep its guard.
- **A query of its own for the description.** A sync changes the description with the task, so
  that query would read the `task` entity and be refetched by the editor's saves all the same.
- **Not refetching the entity on a save.** Lists, previews and search must still follow it.

Writing the cache and cancelling the read needs none of them, and is what a note's editor already
did.

## The markdown layer

TipTap is the editor and holds the schema; reading markdown into the editor's JSON and writing it
back is DevBrain's own, in `src/renderer/editor/markdown/`. It replaced `@tiptap/markdown`, and
reads and writes every note exactly as that package did (checked against it on the
`fixtures/real-world` notes, `docs/` and the READMEs in `node_modules`), except where noted below.

**The rule: no private or undocumented TipTap API.** The layer uses TipTap's public editor,
extension and command APIs (`getSchema`, `setContent`, an extension's storage and commands) and
`marked`'s public API, and nothing else. A document is loaded as JSON through `setContent`.

How to change it safely, find out why a save did what it did, and what to run before a pull
request: [editor/markdown-layer-maintenance.md](editor/markdown-layer-maintenance.md). How it came
to be built this way: [editor/markdown-layer-plan.md](editor/markdown-layer-plan.md).

- `codec.ts`: `MarkdownCodec`, a parser and a serializer for one schema. `read(markdown)` gives
  the document an editor loads and the text's source map; `parseDocument` is that document alone,
  and `parse` the parser's JSON as it is. `parseMarkdown`, `readMarkdown`, `serializeMarkdown` and
  `normalizeMarkdown` (`index.ts`) use one for `createDocumentExtensions()`'s schema, with no
  editor.
- `extension.ts`: `DocumentMarkdown`, the last of `createDocumentExtensions()`, plugs a codec into
  each editor, as methods on the editor, so nothing outside the layer reaches into it:

  | Method                              | Gives                                                                                              |
  | ----------------------------------- | -------------------------------------------------------------------------------------------------- |
  | `editor.getMarkdown()`              | the whole document in the editor's spelling                                                        |
  | `editor.saveMarkdown()`             | the markdown to store: the loaded text while the document is the one loaded, kept text once edited |
  | `editor.markdownToContent(text)`    | markdown from outside as content to insert, without its markers (a paste)                          |
  | `editor.contentToMarkdown(content)` | a document or some nodes as markdown in the editor's spelling (a copy)                             |

  And `contentType: 'markdown'`, which reads a string as markdown for the editor's first `content`
  and for `setContent`. Either way the text is read with `codec.read` and loaded as JSON (a text
  with no blocks, only link definitions, loads as a paragraph showing its lines), and the text,
  its source map and the document it loaded as are kept in the extension's storage (`loaded`),
  for `saveMarkdown()` (`codec.serializeKeeping`). `RichTextEditor` sends what that gives. A
  `setContent` of anything but markdown forgets the loaded text. The codec itself is
  `editor.storage.documentMarkdown.codec`, for what needs more than the methods (a text's source
  map).

- `lexer.ts`: the `marked` instance notes are read with, its own (`new Marked()`, GFM), never the
  global one, so nothing else that uses `marked` changes how notes read, and an editor adds
  nothing to it: the tokenizers are fixed, added once. Each token keeps its `raw` source text.
- `rules/index.ts`: the rule table, `DOCUMENT_RULES`, one `MarkdownRule` per node or mark
  (`types.ts`): the token type it reads (`token`), `parse` (a token to nodes, or a mark on its
  children's text), `render` (a node to markdown; a mark around a placeholder for its text) and, for
  syntax `marked` doesn't read, a `tokenizer`. The rules for TipTap's nodes and marks are in
  `rules/` (`blocks.ts`, `lists.ts`, `marks.ts`, `tables.ts`), ported from TipTap's extensions;
  DevBrain's own are exported beside the node they belong to (`calloutMarkdown` in
  `extensions/callout.ts`, and so on), so a node's schema and its markdown are read together, and
  the UI's versions of a node (`CalloutView`, `EntityLinkView`) share its rule by name. The table's
  order matters: a token type several rules read (`list`) goes to the first that makes something
  of it, and where two tokenizers match at one place the later one wins (`marked` runs the last
  added first).
- `parser.ts`: tokens to JSON. Besides each token's rule it reads blank lines beyond the one
  between two blocks as empty paragraphs (at the top level, and in a quote, callout or collapsible
  section), splits a list that mixes to-dos and bullets into separate lists at each change, and
  puts each mark on the text it spans. `read` gives, with the document, each top-level token's
  place in the text and the nodes it gave.
- `source.ts`: `MarkdownSource`, the source map, made from what `read` gives.
- `keeping.ts`: `writeKeeping`, a document written keeping the text of its source
  (`codec.writeKeeping`, `codec.serializeKeeping`).
- `markup.ts`: `DocumentMarkup`, the `markup` attribute a node or mark keeps its marker in
  (`*` bullets, `__bold__`, an underlined heading), with `stripMarkup` and `hasMarkup`. The
  rules read and write it; `codec.serialize` writes the editor's own spelling whatever markers a
  document has, `codec.serializeWithMarkup` writes them.
- `serializer.ts`: JSON to markdown. It writes a run of text's marks itself, opening and closing
  each where its span starts and ends: the higher priority mark outside (a link around its bold
  text), spaces moved out of a mark's edges, and a mark that has to reopen where two overlap
  written as its HTML tag (`<strong>`). Text is escaped as "What a save changes" says
  (`relaxEntities`, `escapeLineStart`).

Where it reads or writes otherwise than `@tiptap/markdown` did, each a fault of that package's
the layer no longer has:

- **HTML it dropped is kept.** HTML that `marked` reads as inline HTML but no tokenizer takes
  (`<?php … ?>`, `<!DOCTYPE …>`, `<![CDATA[…]]>`, an empty pair like `<kbd></kbd>`) is kept as raw
  HTML, as written; TipTap parsed it through the DOM and lost it on the next save.
- **A note that reads as no blocks** (only link definitions, `[docs]: https://…`) shows its text, a
  line each, however it is loaded; TipTap showed it on the first load only and loaded it empty
  through `setContent`.
- **A list is numbered with digits only** (`1.`, `2)`), as on GitHub and as typing `1. ` in the
  editor makes one. TipTap also read letters and roman numerals (`a.`, `iv)`), and with them any
  word of one or two letters before a full stop: "No. I think so" was read as an item numbered
  "No", and saved as `1. I think so`. Such lines are paragraphs now, a lettered list included,
  and a lettered list that arrives as HTML (`<ol type="a">`, pasted) is written with numbers. A
  paragraph that is `-` or `+` alone is written escaped.
- **A paragraph that holds only an image is a paragraph.** It was read as a bare image among the
  document's blocks, which the schema doesn't allow.
- **A numbered item with no text** (`1.` alone) has an empty paragraph; it had none, and could not
  be written back.
- **A wrapped line has no indentation in the text.** The lines after the first of a list item, and
  the line after a line break, start at their first character that isn't a space, and the spaces
  before a line break are no text either. `<br>` at a line's end is one line break; it was a break
  and a new paragraph once saved.
- **Code is fenced with enough backticks.** A code block that holds a line of three backticks is
  fenced with four; three closed it early.
- **A heading is written on one line,** with `#`s that end its text escaped (`## C \#`); a line
  end in its text made the rest a paragraph, and the `#`s were read as its closing ones.
- **A line break or spaces that end a paragraph are not written:** they read as nothing.
- **A link around an image is kept** (`[![build](badge.svg)](https://ci…)`, a badge): the image's
  node carries the link mark (`linkable` on its rule), is written inside the link, and a click
  on it opens the link. The link was dropped the first time the block was rewritten.
- **Marks close in the reverse of the order they opened in.** `<sub><sup>x</sup></sub>` was
  written `<sub><sup>x</sub></sup>`, and a bold link `[**x**](url)` with its `**` outside the link.
- **Every line of a paragraph is escaped where it would start a block,** not only the first:
  a line that starts `- `, `1. `, `# ` or `>`, or is only `-`s or `=`s (which would make a
  heading of the line above it).
- **A `|` in an item is escaped where its bullet would make a table of it:** an item of only `|`s,
  `:`s and `-`s (`- \|`), which under a line of text read as a table with that line as its header.
- **Every line of a list item is indented under its text.** The lines after the first of an
  item's first paragraph were written at the list's own indent, where one starting with `#236` or
  `<https://…>` ended the item. A blank line in an item is written empty, without indentation.
- **Text after a block in an item is a paragraph.** In an item with no blank line in it, a line
  of text after a code block or a table was read as bare text, its `code` and links as written.
- **HTML in an item has a blank line before and after it:** it goes on to the next blank line,
  and took the block after it.
- **An item with no text is still an item.** A bullet item that holds only a list is written with
  the list on its line (`- - item`), any other empty one as a bare `-`: `- ` and a line end reads
  as a paragraph.
- **A line break with nothing before it on its line is written `<br>`:** the second of two breaks,
  or a paragraph's first. As two spaces it was a blank line and ended the paragraph. And a line
  end before a `<br>` on a line of its own is no part of the text. A paragraph's first break has
  its text on its own line (`<br>text`): alone on a line the tag starts an HTML block, and the
  paragraph came back as its source. In a table cell each break is one `<br>`: a break written
  as a tag ends its line too, and that line end was written as one more, so a cell with two
  breaks gained one at every save.
- **A quote of `>` lines alone reads as a quote holding one empty paragraph,** which is what the
  editor's empty quote is. It read as a quote holding nothing, with nowhere to put the caret.
- **A list after a list of its kind is written with another marker** (`-` then `*`, `1.` then
  `1)`; `withListsApart`, markup.ts), as two lists with one marker are one list in markdown. A
  numbered list ends where the delimiter changes, as a bullet list does where the bullet does.
- **`<` stays `&lt;` where a `>` follows it later in its block, past the run of text it is in:**
  `marked` reads no emphasis between a `<` with no space after it and the next `>`, so a mark that
  starts or ends between the two would go unread. Closed in the same run of text, it is written
  as typed: `a <- b -> c`.
- **A code block whose fence is indented is read.** A fence up to three spaces in (at the top
  level, or four spaces or a tab under a bullet, past the item's text) read as nothing, and the
  code was gone when its block was rewritten. Its lines lose the fence's indentation, and it is
  written back with the fence at the block's own indent.
- **The blank lines after a collapsible section are kept** as empty paragraphs, as after any
  other block.
- **So are the blank lines around a to-do list and after a callout.** The to-do list's tokenizer
  took the blank lines before it, and both stopped at their own line end, so an empty paragraph
  before a to-do list was gone when the note was read again, and one of those after either.
- **An empty paragraph is blank lines, never `&nbsp;`, at the top level and in a quote.** Each is
  two line ends more than the blank line between blocks, which is how blank lines are read there,
  so two paragraphs with two empty ones between them are `a`, five blank lines, `b`. The second
  of two in a row was written `&nbsp;`, which another app shows as text. `&nbsp;` alone on a line
  still reads as an empty paragraph, and a block that holds one is kept as written until it is
  edited. It is still written in three places, where blank lines are not read as paragraphs: for
  the second of two empty paragraphs in a row inside a list item or a callout, in a quote that
  holds nothing but empty paragraphs (`>` lines alone are an empty quote), and for a numbered
  item with no text in a list inside an item (`2.` on an item's last line is read as its text).
- **A bullet item with no text is its marker alone in a list inside an item too** (`-`); it was
  `- &nbsp;`. A list that starts with such an item has a blank line before it: `-` straight
  under a line of text would make a heading of it.
- **Lists with only empty paragraphs between them get different markers,** as two lists side by
  side do: blank lines end no list, so they read as one. A bullet list and a to-do list that far
  apart do too.
- **An address made a link as it is typed or pasted is written bare** (`https://…`), as one read
  from a file is; it was `[https://…](https://…)`. A link made in the editor has
  `form: 'bare'` (the attribute's default in `SafeLink`; reading a file sets the form it was
  written in). It is written in full, as before, once its text
  is no longer its address, and wherever a bare address would not read back as that link: when it
  ends with punctuation or a bracket a bare address gives up, or text follows it with no space
  between (`readsAsBareUrl`, `extensions/safe-link.ts`). That check holds for a bare address read
  from a file too. A link with text of its own (the link toolbar's, an address pasted over a
  selection) is `[text](url)` as it was.
- **An address with a space or an unpaired bracket is written `[text](<url>)`.** Without the `<>`
  it ended at the space or the bracket, and was no link, or another one, when read again.

### The source map

`codec.read(markdown)` returns `{ doc, source, reason }`. `source` is a `MarkdownSource`: which
slice of the text each top-level block of `doc` was read from. A save uses it to write an
unedited block back as it was written (`keeping.ts`).

```ts
interface MarkdownSource {
  text: string; // as loaded; every offset is into it
  lineEnd: '\n' | '\r\n';
  blocks: ({ from: number; to: number; nodes: ProseMirrorNode[] } | null)[];
  between: string[];
  definitions: { from; to; label; href; title; first }[];
}
```

- **A block's slice** is `text.slice(from, to)`: from the block's first line, with its
  indentation, to the last character of its last line that isn't blank. The line end after it and
  any blank lines around it are not part of it.
- **`blocks` follows the document's top-level nodes in order.** A slice gives one node, or
  several: a list that mixes to-dos and bullets is one slice and the lists it is split into. A
  paragraph that holds only an image is a paragraph like any other. `null`
  stands for one empty paragraph read from blank lines: it has no slice, and its blank lines are
  in the text between the blocks around it.
- **`between`** is the text outside the slices: `between[i]` comes before the i-th slice (counting
  only the blocks that have one), and the last entry after the last slice, so there is one more
  entry than there are slices. It holds line ends, blank lines and link reference definitions,
  nothing else. `between[0] + slice 0 + between[1] + … + between[n]` is the text, exactly.
- **`definitions`** are the link reference definitions (`[docs]: https://…`), each inside a
  `between`. `first` marks a label's first definition, the one links read. `marked` gives no
  token for a later definition of the same label (GitHub's `[//]: # (…)` comments); the parser
  finds those in the text between two tokens, so they are listed too, with `first: false`.
- **The nodes are ProseMirror nodes** of the codec's schema (`schema.nodeFromJSON`), so a block
  compares with one in an editor by `Node.eq`, given the editor's own codec
  (`editor.storage.documentMarkdown.codec`): nodes of two schemas are never equal.
  `readMarkdown` uses the schema `parseMarkdown` does.
- **Offsets** are found by looking for each top-level token's `raw` from the end of the token
  before it (`MarkdownParser.read`), after a block's trailing blank lines are made a token of
  their own. A text written with `\r\n` is read as `marked` reads it, with `\n`, and its offsets
  are moved to where they are in the text as loaded, so a slice of such a text holds `\r\n`.

`source` is `null`, and `reason` says why, when the text and what was read can't be lined up. A
save of such a text, once edited, writes the whole document in the editor's spelling:

| `reason`               | The text                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `mixed-line-ends`      | has both `\r\n` and `\n` line ends                                                                    |
| `lone-carriage-return` | has a `\r` that isn't part of `\r\n` (`marked` reads it as a line end)                                |
| `nested-definition`    | defines a label inside a quote, a list item, a callout or a collapsible section                       |
| `unread-text`          | has something between two tokens that isn't a definition or a blank line                              |
| `unread-token`         | has a block that reads as nothing: a token no rule makes a node of                                    |
| `invalid-node`         | reads as a node the schema can't make                                                                 |
| `no-blocks`            | reads as no blocks: empty, or only definitions (loaded as one paragraph, a line of the text per line) |
| `unreadable`           | could not be read at all: reading it threw ("When reading or writing fails")                          |

Of the 1,673 markdown files under `docs/` and `node_modules`, 1,664 have a map; seven mix line
ends, one defines its labels inside a collapsible section and one is only definitions.

## The note format

Notes, and every description, are **GitHub-flavoured markdown**, with a short list of HTML tags for
what GFM has no syntax for, and DevBrain's entity links. Users write it through the editor, never
as HTML: the menus and shortcuts produce it, typing markdown syntax (`## `, `- [ ] `, `**bold**`)
turns into formatting as you type, and pasted rich text is converted into it. A file in this
format reads the same on GitHub. (A code block opens on the third backtick or tilde of a fence
typed at the start of a line, `DocumentCodeBlock`'s input rule: TipTap's own waits for a
language and a space. The language is picked from the block's label, or typed as the new block's
first word and ↵, "Writing keys" above.)

**Markdown (GFM):** headings, paragraphs, bold, italic, strikethrough, inline code, bulleted,
numbered and to-do lists (nested), quotes, code blocks, rules, tables, links and autolinks, images,
hard breaks.

**HTML tags** (`extensions/html-elements.ts`), written exactly as GitHub reads them. Each is a real
element in the editor and takes nothing else from the text, so it needs no sanitizing. Typing the
tag pair (`<kbd>K</kbd>`) applies it too.

| Tag                            | Element                                                                                              | Shortcut  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | --------- |
| `<u>…</u>`                     | Underline                                                                                            | ⌘U        |
| `<kbd>…</kbd>`                 | A key                                                                                                | ⌘⇧K       |
| `<sub>…</sub>`, `<sup>…</sup>` | Subscript, superscript                                                                               | ⌘, and ⌘. |
| `<br>`                         | A line break; written `<br>` only inside a table cell, two trailing spaces elsewhere                 | ⇧↵        |
| `<details>` + `<summary>`      | A collapsible section; `<details open>` keeps it open. The summary is plain text, as GitHub shows it | `/` menu  |

A collapsible section is written as GitHub needs it to read the body as markdown:

```markdown
<details>
<summary>Setup steps</summary>

- While a `/` or `@` menu is open the caret stays in the note, so the editor's element names the
  menu (`aria-controls`) and its highlighted item (`aria-activedescendant`) for a screen reader.
  The menus are the design system's `SlashMenu` and `MentionMenu`, not Base UI, which would move
  focus into the menu.
- Install with `npm ci`

</details>
```

Writing a collapsible section (`DocumentDetails`, `extensions/details.ts`): one inserted from the `/` menu starts open, with
the caret in its summary, which shows "Summary" until it has text. ↵ in the summary goes to the
body, opening the section if it is closed, onto an empty first line (a new one unless the body
starts with one); it never splits the summary. ↵ on the body's empty last line leaves the section
for a new line under it, as in a callout. ⌫ at the start of the body goes back to the end of the
summary, and ⌫ at the start of the summary turns the section back into its lines. The caret never
rests in a closed section's body: whether it is closed is read from the note (`open`), not from
what is drawn.

**Code blocks** are highlighted in their fence's language (` ```ts `), drawn by the design
system's `CodeBlock` with the `syntax-*` tokens (`code-languages.ts`). The language is any name or
alias of highlight.js's common set, about 35 languages; a block with none, or one it doesn't know,
stays plain text and is never guessed. The label over the code opens a searchable menu of the
languages; picking one writes its name in the fence. Highlighting only colours the text, so the
markdown is unchanged. Copy, at the label's end while the block is pointed at or focused, puts the
code on the clipboard as it is (`CodeBlockView.tsx`), in a read-only editor too.

**Callouts**: GitHub's alerts, drawn by the design system's `Callout` (`extensions/callout.ts`).
The marker is alone on the first line; the body is the `>` lines after it, any blocks. GitHub draws
it as an alert, other markdown apps as a quote. Kinds: `NOTE`, `TIP`, `IMPORTANT`, `WARNING`,
`CAUTION`, written in capitals. The slash menu inserts a Note; its title changes the kind.

```markdown
> [!WARNING]
> The migration rewrites every row; run it off-hours.
```

**DevBrain's own, and what is kept but not rendered:**

| Written as                                                             | Shown as                                                                 | Where                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------- |
| `[Fix login](devbrain://task/tsk_…)` (also `project`, `note`, `event`) | An EntityPill with the entity's current title; the label is the fallback | `extensions/entity-link.ts` |
| `![alt](url "title")`                                                  | A chip with the alt text, never the image; in a link, it opens the link  | `extensions/image-link.ts`  |
| Any other HTML (`<div>`, `<span>`, `<img>`, an unclosed `<kbd>`)       | Its source, as text; kept in the file as written                         | `extensions/raw-html.ts`    |
| `[text](javascript:…)` and other refused targets                       | Plain text; the target stays in the file                                 | `extensions/safe-link.ts`   |

An event link may name one occurrence of a series by a third path segment, its original start in
basic ISO form: `[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)`, or for an
all-day meeting its day, `[Offsite](devbrain://event/evt_offsite/20260605)`
(docs/calendar/occurrence-links.md, "Mentions" and "All-day occurrences"; one written before as the
day's local midnight is read as that day). The node holds it as `originalStart`, the segment as
written, and writes it back unchanged; without one the link names the event (a one-off, or in an
older link a whole series). A segment of another form, or one on a task's, project's or note's link, leaves the link an
ordinary link, as an older DevBrain shows the new form. Its pill is that occurrence, named by its
day and drawn cancelled once it is no longer on the calendar (`WorkspaceEntityPill` reads it with
`events.getInstance`). "@" offers a repeating event as its meetings, so it writes such a link; a
mention is never rewritten afterwards (docs/calendar/occurrence-links.md, "Mentions are static").

An entity link is read by `entityLinkTokenizer` (`src/common/entity-links.ts`), which core also
plugs into `marked` to find what a note or description mentions (`src/main/core/mentions`): a
link the editor draws as a pill is a mention, and one in code or raw HTML is neither.

Other HTML only arrives from outside: imported files, Linear, Google descriptions. It is kept as
written so nothing is lost, and so a supported tag added later picks it up.

These follow [untrusted-content.md](security/untrusted-content.md): no raw HTML is rendered, no
remote images are loaded, links open only through `safeExternalUrl` and `Desktop.openUrl`
(the link's card or ⌘/Ctrl-click while editing, a click when read-only), and the window never navigates.

### What a save changes

**Opening a note never changes it, and a save rewrites only the blocks that changed.** The editor
keeps the text it loaded and its source map. While the document is the one it loaded (just
opened, or undone back to it), what it saves is that text, exactly. Once edited, each top-level
block that is still as it was read is written back as its slice of the text, byte for byte, with
the text that stood around it; only the other blocks are written anew, in the editor's spelling
(`keeping.ts`, `codec.writeKeeping`).

```markdown
# Title # Title

- one \* one
- two → \* two

**bold** text **bold** text!
```

Here `!` was typed after "text": the paragraph is written anew (`**bold**`), and the heading, the
`*` list and the single line end between them stay as they were.

- **What is kept.** The document's top-level blocks are matched with the source's in the order
  they were read by a diff (`diffBlocks` in `keeping.ts`: a longest common subsequence on `Node.eq`, the algorithm behind `diff`). A block that matches is kept; one
  that was edited, added or moved is new. Kept blocks that are still neighbours keep the exact
  text between them: blank lines, definitions, a single line end. The text before the first block
  and after the last (the final newline) is kept with them, and so are the file's line ends
  (`\r\n`): new markdown is written with the file's own.
- **Around a new block.** One written where the source had another gets the source's text on
  each side (`### Notes` straight above a list stays so when the list is edited). One added
  between two neighbours gets a blank line on each side. Where a block is removed, its
  neighbours are joined by one blank line.
- **Definitions** (`[docs]: https://…`) stay where they are while a block next to them is kept
  or rewritten in place. One whose surroundings are all gone is written at the end of the text,
  so the kept links that use it still read as links.
- **Empty paragraphs** are blank lines: one the source read from blank lines is kept with the text
  between its neighbours, and each new one is two line ends more, however many are added in a
  row. (Two in a row were `&nbsp;`, and cost the save every other block's text: the document was
  written whole.)
- **The check.** What keeping wrote is read back and compared with the document, block for
  block: a kept block must read as itself, a new one as the editor's spelling of it reads on its
  own. If it doesn't (indented code kept after a new list would continue the list's item), it is
  written again with a blank line around each new block, and if that still reads differently the
  whole document is written in the editor's spelling. Kept text never changes what a note means.

None of the text is kept, and the whole document is written anew (`KeptWriting.whole` says
why), in four cases. In the editor's spelling: when the text has no source map (`no-source`;
"The source map" lists the reasons), when the check fails (`readback-mismatch`), and when keeping
throws (`error`). With the markers its blocks were read with (below), the file's line ends and
its final newline: when no block is as it was read (`nothing-kept`, a note of one paragraph being
edited). The editor counts the first three by reason (`editor.storage.documentMarkdown.wholeWrites`)
and logs each reason once in development, never with the text.

**The check reads back only what the save wrote.** Reading the whole text back on every save
would cost a parse of the note per keystroke's save. Instead each stretch of new blocks is read
with the kept block on either side of it (and the text's definitions, for its reference links),
and must read as those blocks, the kept ones each from its own slice. A kept block that reads as
part of its new neighbour (a to-do list after a new bullet list is one list with it) is read by
what follows it too, so then, and whenever a stretch doesn't read as expected or a definition
moved, the whole text is read (`keeping.ts`, `Keeping.regionsOf`; `check: 'whole'` and `'both'`
ask for the whole text every time).

**A block written anew keeps the markers it was read with.** Where markdown has more than one
spelling and the text used another than the editor's, the node or mark keeps it in a `markup`
attribute (`markup.ts`; null for the editor's own spelling, which everything made in the editor
has), set by the rule that reads it and written back by the same rule:

| Node or mark               | `markup`                          | Written                                 |
| -------------------------- | --------------------------------- | --------------------------------------- |
| `bulletList`, `taskList`   | `*` or `+`                        | each item's bullet; a new item takes it |
| `orderedList`              | `)`                               | `1)` for `1.`                           |
| `taskItem`                 | `X`                               | `[X]` while it is checked               |
| `heading`                  | `setext:=====`, `setext:---`      | the text over its underline, as long    |
| `heading`                  | `##` (closing `#`s)               | `## Title ##`                           |
| `horizontalRule`           | the line (`***`, `___`, `* * *`)  | that line                               |
| `codeBlock`                | the fence (`~~~`, ` ```` `)       | that fence                              |
| `bold`, `italic`, `strike` | `__`, `_`, `~`                    | `__bold__`, `_italic_`, `~struck~`      |
| `hardBreak`                | `\`, or the tag (`<br>`, `<br/>`) | `\` at the line's end, or the tag       |

- The attribute is never drawn, read from HTML or copied: the clipboard
  (`editor.contentToMarkdown`, and `editor.markdownToContent` for a paste), `editor.getMarkdown()`,
  `serializeMarkdown`, `normalizeMarkdown` and a document written whole for want of a map or
  after a failed check use the editor's spelling, and pasted markdown is read without its
  markers (it isn't the note's text).
- A marker is written only where it can stand: an underline under one line of text of its own
  level (a title made a section takes `#`s), a fence no line of the code would close, a `<br>`
  outside a table cell (in a cell a line break is always `<br>`, and has no marker).
- Indented code (four spaces, no fence) has no marker: it stays as written while its block is
  kept, and is fenced once edited.
- **A marker never changes what a block reads as.** A block with markers is written with them,
  read back, and compared with the block: `_it_s` is no emphasis where `*it*s` is, so that
  paragraph is written in the editor's spelling. So is every new block of a save whose markers
  would join it to a neighbour (a `*` list put next to another `*` list).

Besides its markers, a block written anew, and all of a document written whole, are in the
editor's spelling:

- one blank line between the blocks inside it, and around a collapsible section's body;
- nothing where it reads as nothing: the spaces or line break a paragraph ends with, the
  indentation of a wrapped line;
- `-` bullets, `1.` numbers, `**bold**`, `*italic*`, `~~struck~~`, `#` headings, `---`, three
  backticks (indented code too), two trailing spaces for a line break;
- tables padded into columns;
- characters escaped only where they would read back as markup (`\*`, `\_`, `&lt;b`), so `A & B`
  and `x < y` stay as written;
- links written in full: a reference link (`[text][label]`) in an edited block becomes
  `[text](url)`, and its definition stays in the file. A link keeps the form it was read in
  (`<https://…>`, a bare `https://…`), and an address typed or pasted in the editor is bare;
- an empty paragraph as two line ends more, with no `&nbsp;` (but in a list item or a callout,
  for the second of two in a row).

Blocks are matched in order, so of two blocks that swap places one is kept and the other written
anew (with its markers). A list is one block: editing one item rewrites the list, with its
bullets.

### When reading or writing fails

The layer must never lose a note, whatever it is given:

- **Reading throws** (`codec.read` catches it): the text is shown as it is written, a line of a
  paragraph each, with no source map (`unreadable`). `RichTextEditor` keeps that editor
  read-only and says so in a quiet notice above it, for as long as it is shown (a state of the
  text, not an event, so not a toast); `saveMarkdown()` gives the text as loaded, so its file is
  untouched.
- **Keeping throws** (`codec.writeKeeping` catches it): the whole document is written in the
  editor's spelling (`whole: 'error'`).
- **Writing throws altogether** (`editor.saveMarkdown` catches it): it gives what it gave last, so
  nothing new is stored over the last good text, and an error toast says the change wasn't saved. The
  next save that works clears it.

`editor.storage.documentMarkdown.problem` is `unreadable`, `unsaveable` or null, and `onProblem`
hears it change.

### Checking it on real files

Three checks stand beside the cases in the tests:

- **Properties** (`markdown-properties.test.ts`, with `fast-check`): generated documents read back
  as written and are written the same twice; generated texts (the real-world fixtures' blocks in
  any order, with either line end) save unedited as they are, and any single block replaced,
  removed or added saves as the edited document with the rest of the text as it was. `npm test`
  runs 300 cases of each; `MARKDOWN_PROPERTY_RUNS=10000 npm test -- markdown-properties` runs the
  10,000 they were built on. The generated text leaves out bare web and email addresses
  (`www.…`, `a@b.c`, and `+@-.a`, which GFM reads as an email address too), which read as links by
  design, and a run of text has one mark at most.
- **The corpus** (`npm run markdown:corpus -- <folders>`, not part of `npm test`): reads every
  `.md` file under the folders, and for each checks that the source map's pieces are the text,
  that it saves unedited as it is, and that an edit, a removal and an addition at eight of its
  blocks (`--all-blocks` for every one) each save as the edited document and leave the rest of the
  text alone, reading the save back both ways. It prints what it found and exits with 1 when a
  text could be lost. Run it on `docs node_modules`, and on real notes (an Obsidian vault, a
  wiki's checkout) before a release.
- **The file on disk** (`e2e/flows/note-file.spec.ts`): a note's file written as another app
  would write it is opened, left, and edited in one paragraph, and is read back from disk each
  time.

On `docs/` and `node_modules` (1,673 files, 31,371 saves): no text lost or changed, 98.9% of the
saves kept the text outside their block, and 1.1% wrote the whole document (317 of the 331 a
removal that brings its two neighbours together: two lists, which the kept text would join, so
the document is written whole with a different marker on the second). Every file is written the
same the second time the editor writes it whole (the run counts those that aren't as "unstable
spelling"; there were 27 before milestone 5). 205 of the saves gave a document the editor's own
spelling doesn't read back either, and are not counted as a fault: most are the run's own edit
(text added inside a bare address, which stops being bare) or an underlined heading of several
lines, which is written on one.

Timings and budgets: [performance.md](performance.md) ("The editor's markdown").

`src/renderer/tests/editor/markdown.test.ts` holds the documents that must come back unchanged
("markdown round trip"), what a save keeps ("saving what was read"), each marker ("keeping
markers in an edited block") and what a save must never render ("untrusted content through a
save"); `markdown-keeping.test.ts` edits, removes and adds a block at every place in each
real-world fixture, with both line ends. Add a case when a new kind of content must survive.

## Extending it

The document model is `createDocumentExtensions()` (`markdown/index.ts`); `parseMarkdown`,
`serializeMarkdown` and `normalizeMarkdown` use the same schema and rules without an editor. A new
kind of element is a TipTap node (or mark) with:

1. a `MarkdownRule` exported beside it: a `tokenizer` for its syntax (inline or block) if `marked`
   doesn't read it, `parse` to make the node from the token, and `render` to write it back exactly.
   List it in `DOCUMENT_RULES` (`markdown/rules/index.ts`), minding the order there. If its
   syntax has more than one spelling, add it to `MARKUP_TYPES` (`markdown/markup.ts`), read the
   marker in `parse` (`withMarkup`) and write it in `render` (`markupOf`), checking there that
   it can stand, and add a row to the markers' test;
2. `parseHTML`/`renderHTML` for copy and paste;
3. for a React view, `addNodeView()` with `ReactNodeViewRenderer`, as `EntityPillView.tsx` does.

A new HTML tag joins the list in `extensions/html-elements.ts` (and is then left alone by
`raw-html.ts`); check first that GitHub renders it, so the format stays readable there.

Add the schema node to `createDocumentExtensions` and its view in `RichTextEditor`, and a round
trip case to `src/renderer/tests/editor/markdown.test.ts`. Menus that open on a character use
`createSuggestionMenu` (`suggestion/suggestion.tsx`), which positions a design-system menu under the
caret and passes it the keys: `slash-menu.tsx` and `entity-menu.tsx` are the two in use. While a new
query's items load, it keeps the last items on screen (`items`, found for `itemsQuery`), so the menu
never flashes empty between keystrokes; filter by the live `query` only when the menu does it
itself, as the slash menu does.
