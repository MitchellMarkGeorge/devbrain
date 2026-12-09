/* The note editor page the Notes and Editor screen stories share. */
import type { ReactNode } from 'react';
import { EditorTitle } from '../../editor/EditorContent';
import { PageContent } from '../../shell/Page';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';

export function NotePage({
  title,
  edited,
  pills,
  children,
}: {
  title: string;
  edited: string;
  pills: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScreenFrame page="Notes" title={title} actions={<DemoDetailActions />}>
      <PageContent layout="document">
        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column' }}>
          <EditorTitle>{title}</EditorTitle>
          <span
            style={{
              marginTop: 2,
              color: 'var(--subtle-foreground)',
              fontSize: 12,
              lineHeight: '16px',
            }}
          >
            {edited}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>{pills}</div>
          <div style={{ marginTop: 32 }}>{children}</div>
        </div>
      </PageContent>
    </ScreenFrame>
  );
}
