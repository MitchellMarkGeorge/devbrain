/** The Tasks list page the menu screens open over: its header, then the list. */
import type { ReactNode } from 'react';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { TaskList, type TaskListProps } from '../../lists/TaskList';
import { PageContent } from '../../shell/Page';
import { DemoSidebar, ScreenFrame } from '../Shell/AppFrame';
import { LIST_TASKS } from '../Tasks/data';

export function TasksPage({
  states,
  open,
  sidebarCard,
  sidebarAction,
  children,
}: {
  states?: TaskListProps['states'];
  /** one of the header's menus, drawn open */
  open?: 'filter' | 'display';
  /** the sidebar's card above its footer */
  sidebarCard?: ReactNode;
  /** one more action in the sidebar's footer */
  sidebarAction?: ReactNode;
  /** menus held open over the page */
  children?: ReactNode;
}) {
  return (
    <div style={{ position: 'relative', width: 1440, height: 1024 }}>
      <ScreenFrame
        title="Tasks"
        sidebar={<DemoSidebar active="Tasks" card={sidebarCard} footerAction={sidebarAction} />}
      >
        <DemoHeader open={open === 'display' ? true : open} />
        <PageContent layout="list">
          <TaskList tasks={LIST_TASKS} states={states} />
        </PageContent>
      </ScreenFrame>
      {children}
    </div>
  );
}
