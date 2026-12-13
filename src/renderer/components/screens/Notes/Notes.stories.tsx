import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { LinkTo, Add } from '../../ui/icons';
import { ProgressRing } from '../../ui/ProgressRing';
import { Button } from '../../ui/Button';
import { MentionsPill } from '../../detail/MentionsSection';
import { PillPopover } from '../../detail/PillPopover';
import { EditorContent } from '../../editor/EditorContent';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { sampleLinear } from '../../lists/TaskRow/fixtures';
import { NotePage } from './notePage';
import { storyDay } from '../../lib/story-dates';

const meta = {
  title: 'Screens/Notes',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// the tasks made from the note, from Linear
const NOTE_TASKS: LinkedTaskRowData[] = [
  {
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    dueDate: storyDay(2),
    external: sampleLinear('ENG-124'),
  },
  {
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    dueDate: storyDay(-4),
    external: sampleLinear('ENG-131'),
  },
  {
    title: 'Audit token storage',
    status: TaskStatus.NOT_STARTED,
    dueDate: storyDay(-3),
    external: sampleLinear('ENG-118'),
  },
];

/** A note's page as Quiet draws it: its project above the title, its links as pills, the text. */
function NoteScreen({ tasksOpen = false }: { tasksOpen?: boolean }) {
  return (
    <NotePage
      title="Architecture ADR #4 — PKCE"
      edited="Edited yesterday"
      pills={
        <>
          <EntityPill
            interactive
            entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
          />
          <EntityPill
            interactive
            entity={{ type: 'task', title: 'Write ADR #4', status: TaskStatus.COMPLETED }}
          />
          <PillPopover
            glyph={<ProgressRing value={0} total={3} size={12} />}
            label="0/3"
            heading="Tasks"
            defaultOpen={tasksOpen}
            action={
              <>
                <Button size="sm" variant="ghost" icon={LinkTo}>
                  Link
                </Button>
                <Button size="sm" variant="ghost" icon={Add}>
                  New
                </Button>
              </>
            }
          >
            <div>
              {NOTE_TASKS.map((task) => (
                <LinkedTaskRow key={task.title} task={task} onOpen={() => {}} />
              ))}
            </div>
          </PillPopover>
          <MentionsPill mentions={SAMPLE_MENTIONS.slice(2, 6)} />
          <EntityPill interactive glyph={Add}>
            Link
          </EntityPill>
        </>
      }
    >
      <EditorContent>
        <p>
          Status: accepted. The implicit flow returns tokens in the URL fragment, where they leak
          into browser history, logs and referrer headers.
        </p>
        <h2>Decision</h2>
        <p>Every first-party client moves to the authorization code flow with PKCE:</p>
        <ul>
          <li>Use the S256 challenge method and reject plain challenges.</li>
          <li>Generate a new 96-character code verifier for every sign-in.</li>
          <li>Expire authorization codes after 10 minutes.</li>
        </ul>
        <p>The implicit flow stays behind a feature flag for one release, then is removed.</p>
      </EditorContent>
    </NotePage>
  );
}

/** A note's page: the document alone in its 680px column. */
export const NoteEditor: Story = { name: 'Note editor', render: () => <NoteScreen /> };

/** The same in the dark theme. */
export const NoteEditorDark: Story = {
  name: 'Note editor (dark)',
  render: () => <NoteScreen />,
  globals: { theme: 'dark' },
};

/** Its tasks pill open: the tasks made from it, with Link and New. */
export const NoteEditorLinkedTasks: Story = {
  name: 'Note editor (linked tasks)',
  render: () => <NoteScreen tasksOpen />,
};
