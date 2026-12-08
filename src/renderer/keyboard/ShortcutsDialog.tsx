import { Fragment, useMemo, useState } from 'react';
import { Button } from '@renderer/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  type DialogFinalFocus,
} from '@renderer/components/ui/Dialog';
import { Kbd, KbdGroup } from '@renderer/components/ui/Kbd';
import { useFormatKeys } from '@renderer/components/lib/platform';
import { useCommandList, useKeyboard, useKeyboardState } from './KeyboardProvider';
import { KeyScope } from './KeyScope';
import type { Scope } from './scopes';
import { placeSections, shortcutSections } from './shortcuts';
import { keyLabels } from './keys';
import styles from './ShortcutsDialog.module.css';

/**
 * Controlled like `Dialog`; the props `useModals().open` passes fit as they are:
 * `modals.open((props) => <ShortcutsDialog {...props} />)`.
 */
export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** once the opening or closing animation has finished (`useModals` removes the dialog then) */
  onOpenChangeComplete?: (open: boolean) => void;
  /** where focus goes when it closes (`useModals` passes what opened it) */
  finalFocus?: DialogFinalFocus;
  /** the command whose keys the header names ("Press ? to open this any time") */
  openCommand?: string;
  /**
   * the key scopes active where it was opened (the opening command's `ctx.scopes`): their
   * sections (the page's list, board or calendar) come first, marked as this page's
   */
  scopes?: readonly Scope[];
}

const NO_SCOPES: readonly Scope[] = [];

/**
 * The keyboard shortcuts sheet (Figma `7426:43880`), drawn from the active keymap in the current
 * mode, so the keys it shows are the keys that work. Sections are the entries' groups, in as many
 * columns as the window has room for. It opens on the keys that apply where it was opened: the
 * page's own section first (its list, board or calendar), then those for every page; "Show all
 * shortcuts" adds the other pages' sections.
 * It is a modal key scope: while it is open, only Esc (Base UI's) closes it.
 */
export function ShortcutsDialog({
  open,
  onOpenChange,
  onOpenChangeComplete,
  finalFocus,
  openCommand = 'help.shortcuts',
  scopes = NO_SCOPES,
}: ShortcutsDialogProps) {
  const { keymap, platform } = useKeyboard();
  const commands = useCommandList();
  const { mode } = useKeyboardState();
  const formatKeys = useFormatKeys();
  const sections = useMemo(
    () => placeSections(shortcutSections(keymap, commands, mode, platform), scopes),
    [keymap, commands, mode, platform, scopes],
  );
  // the other pages' sections, hidden until asked for
  const [showAll, setShowAll] = useState(false);
  const hidden = sections.filter((section) => !section.relevant).length;
  const shown = showAll ? sections : sections.filter((section) => section.relevant);
  const openKeys = useMemo(() => {
    const entry = keymap.entries.find((e) => e.command === openCommand && !e.hidden);
    return entry
      ? keyLabels(entry.keys, platform, { upperCase: keymap.upperCaseKeys ?? false })
      : [];
  }, [keymap, openCommand, platform]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      finalFocus={finalFocus}
    >
      <DialogContent showClose={false} className={styles.dialog}>
        <KeyScope name="dialog">
          <div className={styles.header}>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            {openKeys.length > 0 && (
              <span className={styles.hint}>
                Press {openKeys.map(formatKeys).join(' ')} to open this any time
              </span>
            )}
          </div>
          <div className={styles.sections}>
            {shown.map((section) => (
              <section
                key={section.title}
                className={styles.section}
                data-here={section.here ? '' : undefined}
              >
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionTitle}>{section.title}</h3>
                  {section.here && <span className={styles.here}>This page</span>}
                </div>
                <dl className={styles.rows}>
                  {section.rows.map((row) => (
                    <div key={row.label} className={styles.row}>
                      <dt className={styles.label}>{row.label}</dt>
                      <dd className={styles.keys}>
                        {row.bindings.map((strokes, i) => (
                          <Fragment key={i}>
                            {i > 0 && <span className={styles.or} aria-hidden />}
                            <KbdGroup>
                              {strokes.map((stroke, j) => (
                                <Kbd key={j} variant="raised">
                                  {stroke}
                                </Kbd>
                              ))}
                            </KbdGroup>
                          </Fragment>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          {hidden > 0 && (
            <div className={styles.footer}>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showAll}
                onClick={() => setShowAll((all) => !all)}
              >
                {showAll ? 'Show fewer shortcuts' : 'Show all shortcuts'}
              </Button>
            </div>
          )}
        </KeyScope>
      </DialogContent>
    </Dialog>
  );
}
