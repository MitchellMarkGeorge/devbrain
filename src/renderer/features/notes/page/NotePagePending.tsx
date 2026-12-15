import { Page, PageContent, Skeleton } from '@renderer/components';
import styles from '../components/detail/NotePage.module.css';

/**
 * A note's page while its loader is slow (the route's pending page), laid out as `NotePage` with
 * its own column and spacing, so nothing moves when it arrives: the title, "Edited …", the pill
 * row, then the text's first lines.
 */
export function NotePagePending() {
  return (
    <Page title="Notes" aria-busy data-testid="note-pending">
      <PageContent layout="document" fill>
        <div className={styles.column} aria-hidden>
          <div className={styles.head}>
            <div className={styles.pendingTitle}>
              <Skeleton width="55%" height={28} />
            </div>
            <div className={styles.pendingEdited}>
              <Skeleton width={96} height={12} />
            </div>
            <div className={styles.pills}>
              <Skeleton shape="circle" width={88} height={24} />
              <Skeleton shape="circle" width={64} height={24} />
            </div>
          </div>
          <div className={`${styles.body} ${styles.pendingLines}`}>
            <Skeleton width="100%" height={14} />
            <Skeleton width="92%" height={14} />
            <Skeleton width="64%" height={14} />
          </div>
        </div>
      </PageContent>
    </Page>
  );
}
