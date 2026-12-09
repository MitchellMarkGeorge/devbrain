/** The Tasks list page the menu screens open over, as in Figma's "Tasks (list)". */
import type { ReactNode } from 'react';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { TaskList, type TaskListProps } from '../../lists/TaskList';
import { PageContent, PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { LIST_TASKS } from '../Tasks/data';

export function TasksPage({
  states,
  open,
  children,
}: {
  states?: TaskListProps['states'];
  /** one of the toolbar's menus, drawn open */
  open?: 'status' | 'filter' | 'display';
  /** menus held open over the page */
  children?: ReactNode;
}) {
  return (
    <div style={{ position: 'relative', width: 1440, height: 1024 }}>
      <ScreenFrame page="Tasks" title="Tasks">
        <PageToolbar
          start={<DemoToolbarStart list="tasks" open={open === 'status' ? open : undefined} />}
          end={
            <DemoToolbarEnd
              list="tasks"
              open={open === 'display' ? true : open === 'filter' ? 'filter' : undefined}
            />
          }
        />
        <PageContent layout="list">
          <TaskList tasks={LIST_TASKS} states={states} />
        </PageContent>
      </ScreenFrame>
      {children}
    </div>
  );
}
