/** The Tasks list page the menu screens open over: its header, then the list. */
import type { ReactNode } from 'react';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { TaskList, type TaskListProps } from '../../lists/TaskList';
import { PageContent } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { LIST_TASKS } from '../Tasks/data';

export function TasksPage({
  states,
  open,
  children,
}: {
  states?: TaskListProps['states'];
  /** one of the header's menus, drawn open */
  open?: 'filter' | 'display';
  /** menus held open over the page */
  children?: ReactNode;
}) {
  return (
    <div style={{ position: 'relative', width: 1440, height: 1024 }}>
      <ScreenFrame page="Tasks" title="Tasks">
        <DemoHeader open={open === 'display' ? true : open} />
        <PageContent layout="list">
          <TaskList tasks={LIST_TASKS} states={states} />
        </PageContent>
      </ScreenFrame>
      {children}
    </div>
  );
}
