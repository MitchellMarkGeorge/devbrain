# TaskComposer

The inline composer that adds a task where its list is: a task page's Subtasks, and the drafted
subtasks and tasks of the Create task and Create project dialogs. It is the Create task dialog's
anatomy at a list's size, so adding one task inline and creating one in the dialog read alike.

- **Card.** `card` on the list (in light, the pills' white, `control-fill`, so the card and its pills read as one surface), a 1px `edge` outline and 12px corners (`radius-xl`), raised as the pills are (`control-shine` along its top and `shadow-control`); 10px × 12px padding (8px on the left, so its icon sits where the rows' status icons do).
- **Title.** The not-started `StatusIcon` (14px, in a 24px slot), then a borderless field in the description's body size (`text-body`), medium, `foreground-strong` ("Subtask title" in `placeholder-foreground` while empty).
- **Description** (`description`, off by default): the rich text editor, which the composer draws itself, as a create dialog's description is ("Add a description…", `descriptionPlaceholder`; `compact`), its pills drawn by `entityPill` (the app's `WorkspaceEntityPill`). "@", pills and links act in the workspace through the editor's host (`EditorHostProvider`, which the app provides at its root and Storybook over a stand-in workspace). It sits under the title's text (32px in), one line until it grows. Left out in a dialog's drafts, where the dialog's own description is just above. When a task is added its markdown goes with it (`onSubmit({ title, description })`, trimmed, left out when blank), and the composer starts the next with an empty one.
- **Foot.** The new task's properties as pills that open their pickers (`pills`: priority, due date), then on the right a ghost Cancel and the add button (`submitLabel`: "Add subtask"), disabled while the title is empty. It is `primary` on a page; in a dialog (`submitVariant="default"`) a `default` button, as the dialog's Create is its one primary button.
- **Keys.** ↵ in the title, or ⌘↵ in the description, adds the task (`onSubmit({ title, description })`); the title and description clear, and the title keeps focus for the next one. ↵ in the description starts a new line, as in any description. Esc closes it (`onCancel`). Both stay inside it: ↵ never submits a form around it and Esc never closes the dialog it is in. The description's text comes from the editor's `onChange`; its keys are heard as they bubble out of the editor.

**`TaskComposerTrigger`** is where it opens: a quiet row ending the list, 36px, a 14px "+" in the
status icons' slot and its label ("Add subtask") in `muted-foreground` (a button's label, so the text tier, not the
placeholder grey, which is for placeholders inside fields); pointed at, the `hover` fill and
`foreground`.

- Stories: `Empty`, `Typing`, `TitleOnly`, `InAList`.

**Base UI:** No Base UI part: plain fields and `Button`s.
