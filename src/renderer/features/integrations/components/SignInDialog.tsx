import { Spinner } from '@renderer/components/ui/Icon/icons';
import type { Provider } from '@common/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  ProviderTile,
} from '@renderer/components';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import { providerEntry } from '../lib/providers';
import styles from './IntegrationsPage.module.css';

export interface SignInDialogProps extends ModalProps {
  /** whose sign-in page opened */
  provider: Provider;
  /** "Connect Google Calendar", "Reconnect Google Calendar", "Sign In with Linear" */
  title: string;
  /** the account being reconnected, or the workspace it is connecting to */
  subtitle: string;
  /** stops waiting: cancels the sign-in in main */
  onCancel: () => void;
}

/**
 * A provider's sign-in, waiting (Figma `7175:34542`, drawn for Google): main has opened the
 * provider's page in the browser, and this waits for it to come back. Cancel, Esc or a click outside cancels the sign-in; the
 * caller closes it once the sign-in has ended either way.
 */
export function SignInDialog({ provider, title, subtitle, onCancel, ...modal }: SignInDialogProps) {
  const { tile, vendor } = providerEntry(provider);
  const onOpenChange = (open: boolean) => {
    if (!open) onCancel();
    modal.onOpenChange(open);
  };
  return (
    <Dialog {...modal} onOpenChange={onOpenChange}>
      <DialogContent showClose={false}>
        <KeyScope name="dialog" />
        <DialogHeader className={styles.dialogHeader}>
          <ProviderTile provider={tile} size={32} />
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{subtitle}</DialogDescription>
          </div>
        </DialogHeader>
        <div className={styles.waiting} role="status">
          <Icon icon={Spinner} size={20} className={styles.spinner} />
          <p className={styles.waitingTitle}>Finish signing in in your browser…</p>
          <p className={styles.waitingText}>
            {vendor}’s sign-in page opened in your default browser. Allow access there and DevBrain
            picks up from here.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
