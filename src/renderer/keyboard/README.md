# Keyboard layer

Commands, scopes, keymaps and one dispatcher, so the app's keys are data and a Vim mode is a second
keymap rather than a rewrite. The plan is in `docs/renderer/implementation-plan.md` ("Keyboard:
commands, keymaps and Vim mode"). Mounted in the app as "Mounting it" says; `Keyboard/KeyboardLayer`
in Storybook mounts it with a demo keymap.

| File                   | What it holds                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `commands.ts`          | `Command`, `CommandContext`, and the `CommandRegistry`                             |
| `undo.ts`              | `Undoable` and the app's `UndoStack`                                               |
| `scopes.ts`            | the scope stack, and `activeScopes` (read from the DOM around the focused element) |
| `keymap.ts`            | `Keymap` and `KeymapEntry`: bindings as data                                       |
| `keys.ts`              | key notation (`mod+k`, `g t`): parsing, reading `keydown`s, and labels for `Kbd`   |
| `dispatcher.ts`        | `KeyDispatcher`: the one capture-phase `keydown` listener, with no React in it     |
| `KeyboardProvider.tsx` | the provider and hooks: `useCommands`, `useRunCommand`, `useKeyboardState`, …      |
| `KeyScope.tsx`         | `<KeyScope name>`: makes a subtree a scope while focus is inside it                |
| `default-keymap.ts`    | the keymap DevBrain ships with, and `createAppCommands(actions)`                   |
| `list-commands.ts`     | `useListCommands(ref, actions)`: the list keys' commands, over a list's ref        |
| `calendar-commands.ts` | `useCalendarCommands(actions)`: the calendar's keys, over its header's handlers    |
| `shortcuts.ts`         | the shortcuts dialog's sections, and a command's keys (`commandShortcut`, for ⌘K)  |
| `ShortcutsDialog.tsx`  | the shortcuts dialog (Figma `7426:43880`)                                          |
| `hints.ts`             | `useHintTarget(ref, action)`: a no-op until Vim's `f` hints                        |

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

Pages and regions register theirs while mounted, inside the scope they apply to:

```tsx
useCommands([{ id: 'list.down', title: 'Down', scope: 'list', run: (ctx, { count = 1 }) => … }]);
return <KeyScope name="list" render={<div className={styles.list} />}>…</KeyScope>;
```

A list registers the list keys with `useListCommands(ref, actions)`, inside `<KeyScope name="list">`:
the list component exposes what the keys do through its ref (`TaskList`'s `TaskListHandle`: move
focus, select, open the status menu) and binds none itself, and the page gives what the rows do
(`open`, `setStatus`, `toggleFavorite`, `trash`). An action left out registers no command.

```tsx
const list = useRef<TaskListHandle>(null);
useListCommands(list, { open: (task) => openEntity(task), trash: (tasks) => moveToTrash(tasks) });
return (
  <KeyScope name="list">
    <TaskList ref={list} tasks={tasks} />
  </KeyScope>
);
```

A page whose keys should work as soon as it is shown, wherever focus was left, makes its scope
`ambient`: it is active while focus is inside it, and also while focus is in no key scope at all
(on nothing, in the sidebar, on a sheet's buttons), but never inside another region such as a
list, which may bind the same keys. The calendar is one. It registers its commands with
`useCalendarCommands`, giving the functions its header's buttons call, so a key and its button
can't differ; ← and → let a widget that moves focus with arrows (the view switch, the side panel's
month, a menu) keep them (`inArrowWidget`):

```tsx
useCalendarCommands({ today, step, setView, newEvent });
return (
  <KeyScope name="calendar" ambient>
    <PageToolbar … />
    <CalendarView … />
  </KeyScope>
);
```

The shortcuts dialog and ⌘K draw a lone letter as it is typed (`c`, `g t`), so it doesn't read as
Shift and the letter (`G` is Shift+G, as in Vim); a chord's letter is a capital (`⌘K`). A keymap
can draw them as key caps with `upperCaseKeys: true`.

Keys a component handles itself (dnd-kit's on the board, a New dialog's ⌘↵, FullCalendar's ↵ on
an event) go in the keymap's `listed`, so the shortcuts dialog shows every key that works; the
dispatcher never runs them.

A dialog the app shows is a modal scope: put `<KeyScope name="dialog">` inside its popup, so no
key outside it fires while it is open (`useConfirm` passes one as `ConfirmDialog`'s child).

A command that can be taken back returns an `Undoable` (`{ label, undo }`), which goes on the undo
stack; `app.undo` (⌘Z, registered by the provider) pops it, and a toast's Undo takes back its own
entry (`undoStack.take(entry)`). `useMoveToTrash` (`shared/hooks`) pushes one and shows the "Moved to
trash · Undo" toast.

## How a key is handled

1. A lone modifier is skipped.
2. With `counts` on, a digit outside a typing target adds to the count (a leading `0` is a key).
3. The stroke joins the pending sequence.
4. The active scopes are walked from the innermost out (an open `dialog` scope hides everything
   outside it; with focus in no scope, the ambient scopes come before `global`). The first scope with a binding that is in the current mode, allowed where the key
   was typed (`allowInTyping` for inputs and IME composition, `allowInEditor` for
   `contenteditable`), and whose command is registered and enabled, decides: a binding the strokes
   start waits up to `sequenceTimeout` (1s) for the next stroke, then runs a binding they complete
   in that scope, if any; a binding they complete runs now.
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
