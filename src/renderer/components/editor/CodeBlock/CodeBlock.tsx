import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import { Check, ChevronDown, Copy } from '../../ui/icons';
import { cn } from '../../lib/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuFilter,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuTrigger,
} from '../../ui/DropdownMenu';
import { Icon } from '../../ui/Icon';
import styles from './CodeBlock.module.css';

/** A language the code block can be set to: its value in the note (` ```ts `) and its name. */
export interface CodeLanguage {
  value: string;
  label: string;
}

export interface CodeBlockProps extends ComponentPropsWithoutRef<'div'> {
  /** the language's name over the code: "TypeScript"; "Plain text" when it has none */
  languageLabel?: string;
  /** the current language's value, ticked in the menu; '' for plain text */
  language?: string;
  /** the languages the menu offers; with `onLanguageChange` the label opens it */
  languages?: readonly CodeLanguage[];
  onLanguageChange?: (language: string) => void;
  /**
   * Copies the code; with it the block has a Copy button. Return the write's promise: the button
   * says "Copied" once it settles, and nothing if it is refused (say that yourself, in a toast).
   */
  onCopy?: () => void | Promise<void>;
  /** the code: a `code` element, highlighted with highlight.js's `hljs-*` classes */
  children?: ReactNode;
}

/**
 * A note's code block: a `card` panel with the language's name as a quiet label over the code in
 * 13px mono, coloured by the `syntax-*` tokens. With `onLanguageChange` the label is a button
 * that opens a searchable menu of the languages. With `onCopy` a quiet Copy button sits at the
 * header's end, shown while the block is pointed at or holds the focus, in a read-only text too.
 */
export const CodeBlock = forwardRef<HTMLDivElement, CodeBlockProps>(function CodeBlock(
  {
    languageLabel = 'Plain text',
    language = '',
    languages = [],
    onLanguageChange,
    onCopy,
    className,
    children,
    ...props
  },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.block, className)} {...props}>
      <div className={styles.header} contentEditable={false}>
        {onLanguageChange ? (
          <DropdownMenuFilter>
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(styles.label, styles.trigger)}
                aria-label={`Language: ${languageLabel}`}
              >
                {languageLabel}
                <Icon icon={ChevronDown} size={12} className={styles.chevron} />
              </DropdownMenuTrigger>
              <DropdownMenuContent width="lg" align="start" aria-label="Language">
                <DropdownMenuSearch aria-label="Search languages" placeholder="Search languages…" />
                <DropdownMenuList>
                  <DropdownMenuRadioGroup
                    value={language}
                    onValueChange={(value: unknown) => onLanguageChange(String(value))}
                  >
                    {languages.map((item) => (
                      <DropdownMenuRadioItem key={item.value} value={item.value}>
                        {item.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuList>
                <DropdownMenuEmpty>No languages match</DropdownMenuEmpty>
              </DropdownMenuContent>
            </DropdownMenu>
          </DropdownMenuFilter>
        ) : (
          <span className={styles.label}>{languageLabel}</span>
        )}
        {onCopy && <CopyButton onCopy={onCopy} />}
      </div>
      <pre className={styles.code}>{children}</pre>
    </div>
  );
});

/** How long the button says "Copied". */
const COPIED_MS = 1500;

// Copy, at the header's end: "Copied" with a tick for a moment once the write settles
function CopyButton({ onCopy }: { onCopy: () => void | Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await onCopy();
    } catch {
      // refused: the caller says so
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <button
      type="button"
      className={cn(styles.label, styles.copy)}
      data-copied={copied ? '' : undefined}
      // the caret stays where it is in the text
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void copy()}
    >
      <Icon icon={copied ? Check : Copy} size={12} />
      {/* said by a screen reader as it changes */}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
