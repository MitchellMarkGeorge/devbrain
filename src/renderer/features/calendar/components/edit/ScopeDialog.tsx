import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  ConfirmDialogChoices,
  confirmDialogStyles,
  VisuallyHidden,
} from '@renderer/components';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import type { OccurrenceScope, ScopeChoice } from '../../lib/occurrence';

export interface ScopeDialogProps extends ModalProps {
  /** a question naming the series: "Change "Standup"?", "Delete "Design review"?" */
  title: ReactNode;
  description: ReactNode;
  /** the choices, those unavailable for this change left out */
  choices: ScopeChoice[];
  /** each choice's consequence: "Only Mon, Jun 22." */
  describe: (scope: OccurrenceScope) => ReactNode;
  actionLabel: ReactNode;
  destructive?: boolean;
  /** adds "This can't be undone." under the description, on its own line, as `ConfirmDialog` does */
  irreversible?: boolean;
  onChoose: (scope: OccurrenceScope) => void;
}

export const SCOPE_LABELS: Record<OccurrenceScope, string> = {
  this: 'This event',
  following: 'This and following events',
  all: 'All events',
};

/**
 * Which occurrences of a series a change or delete applies to (Figma `7424:43188`, `7424:43411`):
 * radio cards for This event, This and following events and All events (those the change can't
 * apply to left out), then Cancel and the action: a delete's tinted as ConfirmDialog's, a change's
 * the primary button. An alert dialog laid out as ConfirmDialog (its `confirmDialogStyles`): it
 * closes through its buttons or Esc.
 */
export function ScopeDialog({
  title,
  description,
  choices,
  describe,
  actionLabel,
  destructive = false,
  irreversible = false,
  onChoose,
  ...modal
}: ScopeDialogProps) {
  const available = choices.filter((choice) => !choice.unavailable);
  const [scope, setScope] = useState<OccurrenceScope>(available[0]?.scope ?? 'all');
  return (
    <AlertDialog {...modal}>
      <AlertDialogContent data-testid="scope-dialog">
        <KeyScope name="dialog" />
        <div className={confirmDialogStyles.body}>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription render={<div />} className={confirmDialogStyles.description}>
              <p>{description}</p>
              {irreversible && <p>This can't be undone.</p>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ConfirmDialogChoices
            label={<VisuallyHidden>Which events</VisuallyHidden>}
            value={scope}
            onValueChange={setScope}
            choices={available.map((choice) => ({
              value: choice.scope,
              label: SCOPE_LABELS[choice.scope],
              description: describe(choice.scope),
            }))}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>Cancel</AlertDialogClose>
          <AlertDialogClose
            render={
              destructive ? (
                <Button variant="destructive" className={confirmDialogStyles.action} />
              ) : (
                <Button variant="primary" />
              )
            }
            onClick={() => onChoose(scope)}
          >
            {actionLabel}
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
