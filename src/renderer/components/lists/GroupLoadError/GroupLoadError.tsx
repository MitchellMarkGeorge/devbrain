import { Button } from '../../ui/Button';
import { Text } from '../../layout/Text';
import styles from './GroupLoadError.module.css';

export interface GroupLoadErrorProps {
  /** what the group holds, in the plural: "tasks", "notes", "projects" */
  noun: string;
  /** reads the group again, and only it */
  onRetry: () => void;
  /** a Retry is under way: the button says so and waits */
  retrying?: boolean;
}

/**
 * A group of a grouped list whose read failed, as its footer under its heading: what couldn't be
 * loaded, and Retry, which reads that group again. The group stays in the list, so a failure
 * never reads as a shorter list. See docs/design-system/components/GroupLoadError.md
 */
export function GroupLoadError({ noun, onRetry, retrying = false }: GroupLoadErrorProps) {
  return (
    <div role="alert" className={styles.row} data-testid="group-load-error">
      <Text tone="muted">These {noun} couldn’t be loaded.</Text>
      <Button size="sm" variant="ghost" disabled={retrying} onClick={onRetry}>
        {retrying ? 'Retrying…' : 'Retry'}
      </Button>
    </div>
  );
}
