import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { PullRequest, Edit, Close, Open } from '@renderer/components/ui/icons';
import { safeUrlSchema } from '@common/safe-url';
import { type Task } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityPill,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';

/** A short name for a pull request's URL: "#123" for GitHub's `/pull/123`, else its host and path. */
export function pullRequestLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const number = /\/pull\/(\d+)/.exec(parsed.pathname)?.[1];
    if (number) return `${parsed.pathname.split('/')[2] ?? ''}#${number}`;
    return `${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
  } catch {
    return url;
  }
}

// the pull request: a pill opening a menu (open, edit, remove), or the URL field while editing
export function PullRequestPill({
  task,
  editing,
  onEditingChange,
  readOnly,
  prefix,
  menu = false,
}: {
  task: Task;
  /** quiet words before it, among a page's links: "Pull request" */
  prefix?: ReactNode;
  /**
   * `true` (a sheet, which has no "…" menu): a click opens a menu (Open, Edit, Remove). `false` (a
   * page): a click opens the pull request; the page's "…" menu edits or removes it
   */
  menu?: boolean;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  readOnly: boolean;
}) {
  const { trpc, ipc } = useWorkspaceApi();
  const showError = useMutationErrorToast();
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const [text, setText] = useState(task.pullRequestUrl ?? '');
  const [invalid, setInvalid] = useState(false);
  const save = (url: string | null) =>
    ipc.tasks.update
      .mutate({ id: task.id, pullRequestUrl: url })
      .catch((error: unknown) => showError(error, "Couldn't save the pull request"));

  const pill = (
    <EntityPill interactive glyph={PullRequest}>
      {task.pullRequestUrl ? pullRequestLabel(task.pullRequestUrl) : 'Pull request'}
    </EntityPill>
  );

  if (editing) {
    const submit = () => {
      const url = text.trim();
      if (url === '') {
        if (task.pullRequestUrl) save(null);
        onEditingChange(false);
        return;
      }
      if (!safeUrlSchema.safeParse(url).success) {
        setInvalid(true);
        return;
      }
      save(url);
      onEditingChange(false);
    };
    return (
      <Popover open onOpenChange={(open) => !open && onEditingChange(false)}>
        <PopoverTrigger render={pill} />
        <PopoverContent align="start" aria-label="Pull request">
          <Input
            autoFocus
            aria-label="Pull request URL"
            aria-invalid={invalid || undefined}
            placeholder="https://github.com/…/pull/123"
            value={text}
            onChange={(event) => {
              setText(event.currentTarget.value);
              setInvalid(false);
            }}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
          />
        </PopoverContent>
      </Popover>
    );
  }
  if (!task.pullRequestUrl) return null;
  const url = task.pullRequestUrl;
  const open = (
    <EntityPill interactive prefix={prefix} glyph={PullRequest} onClick={() => openUrl({ url })}>
      {pullRequestLabel(url)}
    </EntityPill>
  );
  if (readOnly || !menu) return open;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={() => openUrl({ url })}>
          Open pull request
        </DropdownMenuItem>
        <DropdownMenuItem icon={Edit} onClick={() => onEditingChange(true)}>
          Edit link…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Close} onClick={() => save(null)}>
          Remove pull request
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
