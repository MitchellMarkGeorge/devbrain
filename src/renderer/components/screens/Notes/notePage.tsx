/* The note editor page the Notes and Editor screen stories share, as the app draws it. */
import type { ReactNode } from 'react';
import { EditorTitle } from '../../editor/EditorContent';
import { PageContent } from '../../shell/Page';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';

/**
 * A note's page: the document alone in a 680px column. Its project above the title (28px), "Edited
 * … · n words", its pills, then the text.
 */
export function NotePage({
  title,
  edited,
  project,
  pills,
  children,
}: {
  title: string;
  /** "Edited yesterday · 214 words" */
  edited: string;
  /** the project's pill, above the title */
  project?: ReactNode;
  pills: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScreenFrame page="Notes" title={title} actions={<DemoDetailActions />}>
      <PageContent layout="document">
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            maxWidth: 'var(--detail-content-max-width)',
            margin: '0 auto',
          }}
        >
          {project && <div style={{ display: 'flex', marginBottom: 12 }}>{project}</div>}
          <EditorTitle size="page">{title}</EditorTitle>
          <span
            style={{
              marginTop: 6,
              color: 'var(--muted-foreground)',
              font: 'var(--font-weight-normal) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
            }}
          >
            {edited}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 16 }}>{pills}</div>
          <div style={{ marginTop: 32 }}>{children}</div>
        </div>
      </PageContent>
    </ScreenFrame>
  );
}
