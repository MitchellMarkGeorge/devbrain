import { Failed } from '@renderer/components/ui/icons';
import { Button, EmptyState, type EmptyStateProps } from '@renderer/components';

export interface LoadErrorProps {
  /** what couldn't be read, naming it: "This task couldn’t be loaded", "Notes couldn’t be loaded" */
  title: string;
  /** why, in the user's words (default: something went wrong reading the workspace) */
  description?: string;
  /** reads again what failed, and only that */
  onRetry: () => void;
  /** a Retry is under way: the button says so and waits */
  retrying?: boolean;
  /** `page` (the default) centred in a page's content; `inline` in a part of one (over a grid) */
  placement?: EmptyStateProps['placement'];
  className?: string;
}

/**
 * A read that failed, shown where what it read would have drawn (docs/renderer/routing.md,
 * "Errors"): what couldn't be read, why, and Retry, which reads that again. The page around it
 * stays: its title, its header, the rest of its parts.
 */
export function LoadError({
  title,
  description = 'Something went wrong reading this workspace.',
  onRetry,
  retrying = false,
  placement,
  className,
}: LoadErrorProps) {
  return (
    <EmptyState
      role="alert"
      icon={Failed}
      title={title}
      description={description}
      placement={placement}
      className={className}
      data-testid="load-error"
      action={
        <Button size="sm" disabled={retrying} onClick={onRetry}>
          {retrying ? 'Retrying…' : 'Retry'}
        </Button>
      }
    />
  );
}
