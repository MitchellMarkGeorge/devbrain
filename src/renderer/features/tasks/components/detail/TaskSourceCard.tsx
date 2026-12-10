import { useMutation } from '@tanstack/react-query';
import { OpenIn, Restore, Unlink } from '@renderer/components/ui/icons';
import type { Task } from '@common/types';
import {
  Button,
  Card,
  Flex,
  ProviderLogo,
  providerOf,
  Text,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useTaskSource } from './TaskDetailMenu';

export interface TaskSourceCardProps {
  task: Task;
  className?: string;
  /** the card's small label, as the rail's other cards draw theirs */
  labelClassName?: string;
}

/**
 * Where a synced task comes from, as a card in the task page's rail: "Synced from Linear", the
 * provider's mark and the key, its status there and when it last synced, then Open in Linear and
 * Detach (Reattach once detached, which says its edits stay in DevBrain).
 */
export function TaskSourceCard({ task, className, labelClassName }: TaskSourceCardProps) {
  const { formatRelative } = useFormat('minute');
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const { provider, detached, detach, reattach } = useTaskSource(task);
  const external = task.external;
  if (!external) return null;
  const meta = detached
    ? 'Edits stay in DevBrain'
    : [external.statusLabel, formatRelative(external.lastSyncedAt)].filter(Boolean).join(' · ');
  return (
    <Card size="compact" className={className} render={<section aria-label="Source" />}>
      <span className={labelClassName}>
        {detached ? `Detached from ${provider}` : `Synced from ${provider}`}
      </span>
      <Flex align="center" gap="2">
        <ProviderLogo provider={providerOf(external) ?? 'linear'} size={14} />
        <Text size="sm" tone="strong" weight="medium">
          {external.key || provider}
        </Text>
        <Text size="xs" tone="muted" lineClamp={1}>
          {meta}
        </Text>
      </Flex>
      <Flex gap="1" wrap="wrap">
        <Button
          size="sm"
          variant="ghost"
          icon={OpenIn}
          onClick={() => openUrl({ url: external.url })}
        >
          Open in {provider}
        </Button>
        {detached ? (
          <Button size="sm" variant="ghost" icon={Restore} onClick={() => reattach()}>
            Reattach
          </Button>
        ) : (
          <Button size="sm" variant="ghost" icon={Unlink} onClick={detach}>
            Detach
          </Button>
        )}
      </Flex>
    </Card>
  );
}
