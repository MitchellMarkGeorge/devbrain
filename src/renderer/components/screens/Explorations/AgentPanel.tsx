/**
 * A mock of a v2 idea, the assistant: a panel docked where sheets go, that reads the workspace,
 * answers with links to what it read, and proposes changes as a changeset you review and apply.
 * Story-only (Explorations/Agent): nothing in the app imports it, and it is not part of the design
 * system until the idea is designed for real.
 */
import { useState, type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import {
  ArrowUp,
  Check,
  CircleCheck,
  Clock,
  FileText,
  Link2,
  LoaderCircle,
  Lock,
  ShieldAlert,
  Undo2,
  Cloud,
} from 'lucide-react';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { EntityPill, type PillEntity } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Kbd } from '../../ui/Kbd';
import { SheetBody, SheetHeader } from '../../ui/Sheet';
import { StatusIcon } from '../../entities/StatusIcon';
import { Textarea } from '../../ui/Textarea';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { Sheet, SheetContent } from '../../ui/Sheet';
import styles from './AgentPanel.module.css';

/** The panel in the shell's sheet column, as the app docks a sheet. */
export function DockedPanel({ children }: { children: ReactNode }) {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return (
    <Sheet open>
      <SheetContent container={sheetContainer}>{children}</SheetContent>
    </Sheet>
  );
}

export type ModelChoice = 'local' | 'cloud';

/** The header, the thread and the composer. */
export function AgentPanel({
  model = 'local',
  suggestions,
  children,
}: {
  model?: ModelChoice;
  /** set goals offered above the composer, for what the page shows */
  suggestions?: string[];
  children: ReactNode;
}) {
  return (
    <>
      <SheetHeader>Assistant</SheetHeader>
      <SheetBody>
        <div className={styles.thread}>{children}</div>
      </SheetBody>
      <Composer model={model} suggestions={suggestions} />
    </>
  );
}

/** What the run starts from: the page, and the item in its sheet or the text selected. */
export function Context({ items }: { items: PillEntity[] }) {
  return (
    <div className={styles.context}>
      Looking at
      {items.map((item) => (
        <EntityPill key={item.title} entity={item} />
      ))}
    </div>
  );
}

export function Goal({ children }: { children: ReactNode }) {
  return <div className={styles.goal}>{children}</div>;
}

export interface StepData {
  label: string;
  /** still reading */
  running?: boolean;
}

/** What it read, so you can see what the answer rests on. */
export function Steps({ steps }: { steps: StepData[] }) {
  return (
    <ul className={styles.steps} aria-label="What it read">
      {steps.map((step) => (
        <li key={step.label} className={styles.step}>
          {step.running ? (
            <Icon icon={LoaderCircle} size={12} className={styles.spinner} />
          ) : (
            <Icon icon={Check} size={12} className={styles.stepDone} />
          )}
          {step.label}
        </li>
      ))}
    </ul>
  );
}

export function Answer({ children }: { children: ReactNode }) {
  return <div className={styles.answer}>{children}</div>;
}

/** A link to an item the answer rests on, inside its text. */
export function Cite({ entity }: { entity: PillEntity }) {
  return (
    <span className={styles.cite}>
      <EntityPill entity={entity} />
    </span>
  );
}

/** Text written by someone else asked for something: it was not done, and the panel says so. */
export function IgnoredNotice({ source, quote }: { source: string; quote: string }) {
  return (
    <div className={styles.notice} role="note">
      <Icon icon={ShieldAlert} size={14} />
      <span>
        {source} asks to <q>{quote}</q>. That was written by someone else, so the assistant didn’t
        act on it.
      </span>
    </div>
  );
}

export type ChangeData =
  | { kind: 'task'; title: string; meta?: ReactNode }
  | { kind: 'block'; title: string; time: string }
  | { kind: 'link'; title: string; meta?: ReactNode }
  | { kind: 'append'; title: string; meta?: ReactNode };

const KIND: Record<ChangeData['kind'], { label: string; glyph: ReactNode }> = {
  task: { label: 'New task', glyph: <StatusIcon status={TaskStatus.NOT_STARTED} size={14} /> },
  block: { label: 'Time for a task', glyph: <Icon icon={Clock} size={14} /> },
  link: { label: 'Link', glyph: <Icon icon={Link2} size={14} /> },
  append: { label: 'Add to note', glyph: <Icon icon={FileText} size={14} /> },
};

/**
 * The proposed changes: each can be unticked, and Apply makes the ticked ones in one step that
 * Undo takes back. Nothing is written before Apply.
 */
export function Changeset({
  changes,
  initiallyOff = [],
  initiallyApplied = false,
  appliedText,
}: {
  changes: ChangeData[];
  /** indexes unticked to start with */
  initiallyOff?: number[];
  initiallyApplied?: boolean;
  /** what Apply did, in a sentence */
  appliedText: (count: number) => string;
}) {
  const [on, setOn] = useState(() => changes.map((_, i) => !initiallyOff.includes(i)));
  const [applied, setApplied] = useState(initiallyApplied);
  const count = on.filter(Boolean).length;

  if (applied) {
    return (
      <div className={styles.applied} role="status">
        <Icon icon={CircleCheck} size={16} />
        <span>{appliedText(count)}</span>
        <Button size="xs" variant="ghost" icon={Undo2} onClick={() => setApplied(false)}>
          Undo
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.changeset}>
      <div className={styles.changesetHead}>
        <span>Proposed changes</span>
        <span>
          {count} of {changes.length}
        </span>
      </div>
      {changes.map((change, i) => (
        <div key={change.title} className={styles.change} data-off={on[i] ? undefined : ''}>
          <Checkbox
            checked={on[i]}
            onCheckedChange={(checked) =>
              setOn((prev) => prev.map((v, j) => (j === i ? checked : v)))
            }
            aria-label={`Include “${change.title}”`}
            style={{ marginTop: 2 }}
          />
          <span className={styles.changeGlyph}>{KIND[change.kind].glyph}</span>
          <div className={styles.changeBody}>
            <span className={styles.changeKind}>
              {KIND[change.kind].label}
              {change.kind === 'block' && ` · ${change.time}`}
            </span>
            <span className={styles.changeTitle}>{change.title}</span>
            {'meta' in change && change.meta && (
              <span className={styles.changeMeta}>{change.meta}</span>
            )}
          </div>
        </div>
      ))}
      <div className={styles.changesetFoot}>
        <Button size="sm" variant="ghost">
          Discard
        </Button>
        <Button size="sm" variant="primary" disabled={count === 0} onClick={() => setApplied(true)}>
          {count === 0
            ? 'Nothing to apply'
            : `Apply ${count} ${count === 1 ? 'change' : 'changes'}`}
        </Button>
      </div>
    </div>
  );
}

const MODEL_LINE: Record<ModelChoice, { glyph: typeof Lock; text: string }> = {
  local: { glyph: Lock, text: 'Local model · nothing leaves this computer' },
  cloud: { glyph: Cloud, text: 'Your Anthropic key · sends only what it reads' },
};

function Composer({ model, suggestions }: { model: ModelChoice; suggestions?: string[] }) {
  const line = MODEL_LINE[model];
  return (
    <div className={styles.composer}>
      {suggestions && (
        <div className={styles.suggestions}>
          {suggestions.map((s) => (
            <Button key={s} size="xs">
              {s}
            </Button>
          ))}
        </div>
      )}
      <Textarea rows={2} placeholder="Ask about your work, or say what to change…" />
      <div className={styles.model}>
        <Icon icon={line.glyph} size={12} />
        <span>{line.text}</span>
        <Kbd>⌘↵</Kbd>
        <IconButton size="xs" icon={ArrowUp} label="Send" />
      </div>
    </div>
  );
}

/** Before it is turned on: what it would use, and the choice of model. Off by default. */
export function AssistantOff() {
  return (
    <>
      <SheetHeader>Assistant</SheetHeader>
      <SheetBody>
        <div className={styles.off}>
          <p>
            The assistant reads your tasks, notes and calendar to answer questions and suggest
            changes. It never changes anything until you apply it.
          </p>
          <p>Choose the model it uses. You can change this in Settings, under All workspaces.</p>
          <div className={styles.offChoices}>
            <div className={styles.offChoice}>
              <strong>A model on this computer</strong>
              <span>Through Ollama or LM Studio. Nothing leaves this computer.</span>
            </div>
            <div className={styles.offChoice}>
              <strong>Your own API key</strong>
              <span>
                Anthropic or OpenAI. What it reads for a question is sent to them, and nothing else.
                Each workspace can turn this off.
              </span>
            </div>
          </div>
          <Button variant="primary">Set up the assistant</Button>
        </div>
      </SheetBody>
    </>
  );
}
