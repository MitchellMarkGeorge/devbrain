import type { ReactNode } from 'react';
import { Heading, Page, PageContent } from '@renderer/components';
import styles from './SettingsPage.module.css';

/**
 * A settings section's page: its 640px column with the section's title (24px) and what it covers,
 * then its groups. The title bar reads "Settings › <title>", after the workspace's name. A page deeper than its section (an
 * integration's) passes a `header` of its own in place of the title and lead.
 */
export function SettingsSectionPage({
  title,
  description,
  header,
  children,
}: {
  title: string;
  description?: ReactNode;
  header?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Page title={`Settings › ${title}`}>
      <PageContent layout="settings" data-testid="page">
        {header ?? (
          <header>
            <Heading level={1} variant="document">
              {title}
            </Heading>
            {description != null && <p className={styles.lead}>{description}</p>}
          </header>
        )}
        <div className={styles.sections}>{children}</div>
      </PageContent>
    </Page>
  );
}
