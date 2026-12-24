# Keyboard layer

Commands, scopes, keymaps and one dispatcher, so the app's keys are data and a Vim mode is a second
keymap rather than a rewrite. The plan is in `docs/renderer/implementation-plan.md` ("Keyboard:
commands, keymaps and Vim mode"). Mounted in the app as "Mounting it" says; `Keyboard/KeyboardLayer`
in Storybook mounts it with a demo keymap.

What every part of the app offers from the keyboard, what still needs the mouse, and the checklist
for new features are in `docs/renderer/keyboard-access.md`.

| File                   | What it holds                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `commands.ts`          | `Command`, `CommandContext`, and the `CommandRegistry` (which registration runs)      |
| `undo.ts`              | `Undoable` and the app's `UndoStack`                                                  |
| `scopes.ts`            | the scope stack, and `readScopes` (read from the DOM around the focused element)      |
| `keymap.ts`            | `Keymap` and `KeymapEntry`: bindings as data                                          |
| `keys.ts`              | key notation (`mod+k`, `g t`): parsing, reading `keydown`s, and labels for `Kbd`      |
| `dispatcher.ts`        | `KeyDispatcher`: the one capture-phase `keydown` listener, with no React in it        |
| `KeyboardProvider.tsx` | the provider and hooks: `useCommands`, `useRunCommand`, `useKeyboardState`, …         |
| `KeyScope.tsx`         | `<KeyScope name>`: makes a subtree a scope while focus is inside it                   |
| `default-keymap.ts`    | the keymap DevBrain ships with, and `createAppCommands(actions)`                      |
| `list-commands.ts`     | `useListCommands(ref, actions)`: the list keys' commands, over a list's ref           |
| `return-focus.ts`      | focus given back by a closing popup shows its ring only where the keyboard had put it |
| `widgets.ts`           | `inArrowWidget`: whether focus is in a widget that moves focus with arrows itself     |
| `board-commands.ts`    | `useBoardCommands(ref, actions)`: the board's keys, over a board's ref                |
| `calendar-commands.ts` | `useCalendarCommands(actions)`: the calendar's keys, over its header's handlers       |
| `shortcuts.ts`         | the shortcuts dialog's sections, and a command's keys (`commandShortcut`, for ⌘K)     |
| `ShortcutsDialog.tsx`  | the shortcuts dialog (Figma `7426:43880`)                                             |
| `hints.ts`             | `useHintTarget(ref, action)`: a no-op until Vim's `f` hints                           |

## Mounting it

As built: the provider is in `AppWindow` (`app/AppWindow.tsx`), around the router, so the root
layout (`app/Root.tsx`) can clear the undo stack as a switch of workspace starts; the app-wide commands are `useAppCommands` (`layouts/workspace/hooks/use-app-commands.ts`), called by the
workspace layout, whose ⌘\ runs the `WorkspaceShell`'s toggle through its `controlsRef` (the shell
binds no keys itself).

The provider goes around the router, and so around the root layout's `ModalProvider`, as dialogs
shown with `useModals` render there, the shortcuts dialog reads the keyboard's context, and the root
layout clears the undo stack:

```tsx
<KeyboardProvider keymap={defaultKeymap}>
  <RouterProvider router={router} />
</KeyboardProvider>
```

The workspace layout registers the app-wide commands with what they do, as the router and the
dialogs live outside this folder. An action left out (one not built yet) registers no command:

```tsx
const modals = useModals();
useCommands(
  createAppCommands({
    goTo: (page) => navigate({ to: `/app/$workspaceId/${page}`, params: { workspaceId } }),
    openShortcuts: () => modals.open((props) => <ShortcutsDialog {...props} />),
    toggleSidebar,
  }),
);
```

A region's commands belong to its key scope: give them to it, and `<KeyScope commands>` registers
them while mounted, bound to its element:

```tsx
const commands = [{ id: 'list.down', title: 'Down', scope: 'list', run: (ctx, { count = 1 }) => … }];
return <KeyScope name="list" commands={commands} render={<div className={styles.list} />}>…</KeyScope>;
```

Several regions can bind the same ids (the page's list and a sheet's subtasks both register
`list.down`), so a registration bound to a scope's element runs only while that element is an
active scope, innermost first: each list runs its own keys, the one focus is in or else the
ambient one, however many are mounted and whichever mounted last. A command registered with
`useCommands` and no element (the app-wide ones, the calendar's) runs wherever its scope is active,
the newest registration of its id winning (`CommandRegistry.resolve`). `useCommands(commands,
{ element })` binds to a scope drawn elsewhere.

A list's commands are `useListCommands(ref, actions)`'s (a hook, as it takes the ref while
rendering): the list component exposes what the keys do
through its ref (`TaskList`'s `TaskListHandle`: move focus, select, open the status menu) and binds
none itself, and the page gives what the rows do (`open`, `setStatus`, `toggleFavorite`, `trash`, and `setSubtasksShown` with `hasSubtasks` for
→ and ←). An action left out registers no command.

```tsx
const list = useRef<TaskListHandle>(null);
const keys = useListCommands(list, {
  open: (task) => openEntity(task),
  trash: (tasks) => moveToTrash(tasks),
});
return (
  <KeyScope name="list" ambient commands={keys}>
    <TaskList ref={list} tasks={tasks} />
  </KeyScope>
);
```

A page whose keys should work as soon as it is shown, wherever focus was left, makes its scope
`ambient`: it is active while focus is inside it, and also while focus is in no key scope at all
(on nothing, in the sidebar, on a sheet's buttons), but never inside another region such as a
sheet's list, which may bind the same keys. A command sees which in `ctx.ambient`.

Each page's main list is ambient (Tasks' list and group views, Projects, Notes, Trash); a list
beside it (the sheet's or the task page's subtasks) is not, so its keys need focus in it. From
outside the list:

- ↓ ↑ Home End move focus into it; from no row yet, ↓ lands on the first row and ↑ on the last.
  They leave a widget that moves focus with arrows (a menu, a toolbar, a toggle group) its keys
  (`inArrowWidget`).
- Shift+↓ ↑ (and Shift+j k) extend the selection as they move, or shrink it going back over
  selected rows, however those were selected (`extendSelection`), and ⌘A selects every loaded row (`selectAll`), as in Linear; a list that selects has both.
- The keys for the selection (1–3, `f`, ⌘⌫) act on it, as the selection bar shows it; with none,
  they let the key through.
- ↵, `x`, `s`, → ← and Esc do nothing and let the key through: no row has focus, ↵ belongs to the
  link or button that has it, and Esc to whatever else is open (a sheet, a popover).

The board is ambient as well, with keys of its own (`useBoardCommands(ref, actions)` in
`board-commands.ts`, over the board's `BoardKeyTarget`): ↓ ↑ in a column, → ← across columns
(to the card at the same place, skipping empty ones), Home End, and ↵, 1–3, `f`, ⌘⌫ on the focused
card, bound in the `board` scope to the same `row.*` ids the lists use. While a card is picked up
(dnd-kit's keyboard drag), every one of them is disabled, so the key goes through to dnd-kit, whose
← → move the card, Space or ↵ drop it and Esc puts it back. A `BoardColumn` binds no keys; the board
moves focus through each column's `handle`.

The calendar is ambient too. It registers its commands with `useCalendarCommands`, giving the
functions its header's buttons call, so a key and its button can't differ; ← and → let a widget
that moves focus with arrows (the view switch, the side panel's month, a menu) keep them
(`inArrowWidget`):

```tsx
useCalendarCommands({ today, step, setView, newEvent });
return (
  <KeyScope name="calendar" ambient>
    <PageToolbar … />
    <CalendarView … />
  </KeyScope>
);
```

The shortcuts dialog opens on the keys that apply where it was opened, in as many columns as the
window has room for: `help.shortcuts` hands its `ctx.scopes` to `ShortcutsDialog`'s `scopes`, and
`placeSections` puts the sections of the page's active scopes first, marked "This page" (Lists on
Tasks, Board on the board, Calendar on the calendar), then those for every page (Everywhere,
Dialogs and search). The other pages' sections are hidden until "Show all shortcuts".

The shortcuts dialog and ⌘K draw a lone letter as it is typed (`c`, `g t`), so it doesn't read as
Shift and the letter; a letter with Shift (the stroke `J`, bound as `shift+j`) is drawn with its
Shift, `⇧J` (Shift+J off macOS), as `⇧↓` is. A chord's letter is a capital (`⌘K`). A keymap can draw
lone letters as key caps with `upperCaseKeys: true`.

Keys a component handles itself (dnd-kit's on the board, a New dialog's ⌘↵, FullCalendar's ↵ on
an event) go in the keymap's `listed`, so the shortcuts dialog shows every key that works; the
dispatcher never runs them.

A dialog the app shows is a modal scope: put `<KeyScope name="dialog">` inside its popup, so no
key outside it fires while it is open (`useConfirm` passes one as `ConfirmDialog`'s child).

A command that can be taken back returns an `Undoable` (`{ label, undo }`), which goes on the undo
stack; `app.undo` (⌘Z, registered by the provider) pops it, and a toast's Undo takes back its own
entry (`undoStack.take(entry)`). An entry's `undo` throws when it fails, for whoever asked to say
so.

- **⌘Z says what it took back.** The change may be off screen, so the provider reports it
  (`onUndone`, `onUndoError`) and the app (`AppWindow`) shows "Undid: " and the entry's label, or
  that the change couldn't be undone. Write a label that reads after "Undid: " and names its kind
  of item: "Project status changed", "Note renamed".
- **A toast with Undo** is shown with `showUndoToast` (`shared/lib/undo-toast.ts`): it closes once
  its entry has left the stack (taken back by ⌘Z, say), so it never offers an Undo that does
  nothing. `useMoveToTrash` and the tasks' actions use it.
- **Who pushes:** `useMoveToTrash`; a task's status, priority, due date and project
  (`useTaskActions`); a project's status, dates, colour and name (`useProjectActions`); a note's
  name and project (`useNoteActions`); the calendar's moves. A change is undoable only when what
  it replaced is at hand (the row or page that made it carries the old value).

## How a key is handled

1. A lone modifier is skipped. A held key's repeats (`event.repeat`) run nothing, unless the
   binding is marked `repeat` (moving through a list or the board, and Shift+↓ ↑ j k, which keep
   going while held, as in Linear and Gmail): a held `x` or ⌘⌫ acts once. A repeat of a key the
   keymap binds is swallowed, and one of a key it doesn't goes on to the page.
2. With `counts` on, a digit outside a typing target adds to the count (a leading `0` is a key).
3. The stroke joins the pending sequence.
4. The active scopes are walked from the innermost out (an open `dialog` scope hides everything
   outside it; with focus in no scope, the ambient scopes come before `global`). The first scope
   with a binding that is in the current mode, allowed where the key was typed (`allowInTyping`
   for inputs and IME composition, `allowInEditor` for `contenteditable`), and whose command is
   registered here and enabled, decides: a binding the strokes start waits up to
   `sequenceTimeout` (1s) for the next stroke, then runs a binding they complete in that scope, if
   any; a binding they complete runs now. Of a command's registrations, the one bound to the
   innermost active scope's element runs, else the newest bound to none; one bound to an element
   that isn't active never does.
5. Nothing matches: the sequence and count are dropped, and the key goes on to the page.

## Adding Vim

A Vim keymap is a `Keymap` with `modes: ['normal', 'insert', 'visual', 'command']` and
`counts: true`, binding the same commands (`list.down`, `row.trash`, `nav.tasks`) to
other keys, and a few of its own (`mode.insert` calling `ctx.setMode('insert')`). The setting
`general.keyboardMode` picks which keymap the provider gets. The `VimSketch` story shows one. What
is still to build for it, none of which changes the layer:

- the mode commands, and entering Insert mode when focus moves into a text field;
- a status line and a which-key popup, from `useKeyboardState()` (`mode`, `pending`, `count`);
- the `:` command line, running `useCommandList()`'s commands through `dispatcher.run`;
- `f` hints, filling in `useHintTarget`;
- Normal mode inside the editor, as a ProseMirror plugin: the dispatcher leaves `contenteditable`
  alone.
