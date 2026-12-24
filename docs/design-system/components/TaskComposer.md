# TaskComposer

The inline composer that adds a task where its list is: a task page's Subtasks, and the drafted
subtasks and tasks of the Create task and Create project dialogs. It is the Create task dialog's
anatomy at a list's size, so adding one task inline and creating one in the dialog read alike.

- **Card.** The rail card's surface: `rail-card` in an inset 1px `rail-card-edge` and no shadow, with 12px corners (`radius-xl`) and 8px padding, so its icon sits where the rows' status icons do. In light it is a light grey ground its white pills stand on; in dark a wash of white, a step lighter than whatever it is on, a page or a dialog. Not `board-card`, which is mixed for the page and sinks below a dialog's fill.
- **Title.** The not-started `StatusIcon` (14px, in a 24px slot), then a borderless field in the size of the rows it adds to (13px, `text-sm`), medium, `foreground-strong` ("Subtask title" in `placeholder-foreground` while empty).
- **Description** (`description`, off by default): the rich text editor, which the composer draws itself, as a create dialog's description is ("Add a description…", `descriptionPlaceholder`; `compact`), its pills drawn by `entityPill` (the app's `WorkspaceEntityPill`). "@", pills and links act in the workspace through the editor's host (`EditorHostProvider`, which the app provides at its root and Storybook over a stand-in workspace). It sits under the title's text (32px in), at its 13px, one line until it grows. Left out in a dialog's drafts, where the dialog's own description is just above. When a task is added its markdown goes with it (`onSubmit({ title, description })`, trimmed, left out when blank), and the composer starts the next with an empty one.
- **Foot.** 8px under the text and starting under the icon, so in a sheet the pills and the buttons usually fit one line (they wrap when they don't). The new task's properties as pills that open their pickers (`pills`: priority, due date), then on the right a ghost Cancel and the add button (`submitLabel`: "Add subtask"), disabled while the title is empty. It is `primary` on a page; in a dialog (`submitVariant="default"`) a `default` button, as the dialog's Create is its one primary button.
- **Keys.** ↵ in the title, or ⌘↵ in the description, adds the task (`onSubmit({ title, description })`); the title and description clear, and the title keeps focus for the next one. ↵ in the description starts a new line, as in any description. Esc closes it (`onCancel`). Both stay inside it: ↵ never submits a form around it and Esc never closes the dialog it is in. The description's text comes from the editor's `onChange`; its keys are heard as they bubble out of the editor.

**`TaskComposerTrigger`** is where it opens: a quiet row ending the list, 36px, a 14px "+" in the
status icons' slot and its label ("Add subtask") in `muted-foreground` (a button's label, so the text tier, not the
placeholder grey, which is for placeholders inside fields); pointed at, the `hover` fill and
`foreground`.

- Stories: `Empty`, `Typing`, `TitleOnly`, `InAList`.

**Base UI:** No Base UI part: plain fields and `Button`s.
