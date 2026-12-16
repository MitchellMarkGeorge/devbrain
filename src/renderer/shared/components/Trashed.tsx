import { Delete, Restore, Trash } from '@renderer/components/ui/icons';
import { Button, cn, Icon, useFormat } from '@renderer/components';
import styles from './Trashed.module.css';

/**
 * Under a trashed item's title, which shows it read-only (opened from Trash): the trash can and
 * when it went there ("Trashed 3m ago", as its Trash row says it), in grey on the group band as
 * wide as the text, the can in red.
 */
export function TrashedStatus({ archivedAt, className }: { archivedAt: Date; className?: string }) {
  const { formatRelative } = useFormat('minute');
  const when = formatRelative(archivedAt);
  return (
    <div role="status" className={cn(styles.status, className)}>
      <Icon icon={Trash} size={14} className={styles.icon} />
      <span>
        Trashed {when.charAt(0).toLowerCase()}
        {when.slice(1)}
      </span>
    </div>
  );
}

/**
 * A trashed item's page actions, in the title bar where its star and "…" are otherwise: Delete
 * forever (quiet until pointed at; it asks first) and Restore.
 */
export function TrashedActions({
  onRestore,
  onDelete,
}: {
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <Button
        size="sm"
        variant="destructive-ghost"
        icon={Delete}
        className={styles.delete}
        onClick={onDelete}
      >
        Delete forever
      </Button>
      <Button size="sm" icon={Restore} onClick={onRestore}>
        Restore
      </Button>
    </>
  );
}
