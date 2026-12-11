import type { ReactNode } from 'react';
import { TaskPriority } from '@common/types';
import { Calendar, ParentTask } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { ProgressRing } from '../../ui/ProgressRing';
import { SwatchDot } from '../../ui/SwatchDot';
import { PriorityIcon } from '../../entities/PriorityIcon';
import type { Swatch } from '../../types';

// A "To schedule" row's second line for the stories, as features/calendar's ToSchedule draws it:
// each part its glyph then its text, 10px apart.

const part = { display: 'inline-flex', alignItems: 'center', gap: 4 } as const;

export function agendaMeta({
  project,
  high,
  parent,
  subtasks,
  meeting,
}: {
  project?: [string, Swatch];
  high?: boolean;
  parent?: string;
  subtasks?: [number, number];
  meeting?: string;
}): ReactNode {
  return (
    <>
      {project && (
        <span style={part}>
          <SwatchDot color={project[1]} />
          {project[0]}
        </span>
      )}
      {high && (
        <span style={part}>
          <PriorityIcon priority={TaskPriority.HIGH} size={12} />
          High
        </span>
      )}
      {parent && (
        <span style={part}>
          <Icon icon={ParentTask} size={12} />
          {parent}
        </span>
      )}
      {subtasks && (
        <span style={part}>
          <ProgressRing value={subtasks[0]} total={subtasks[1]} size={12} />
          {subtasks[0]}/{subtasks[1]}
        </span>
      )}
      {meeting && (
        <span style={part}>
          <Icon icon={Calendar} size={12} />
          {meeting}
        </span>
      )}
    </>
  );
}
