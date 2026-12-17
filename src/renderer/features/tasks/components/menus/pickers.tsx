import { useState, type ComponentProps, type ReactNode } from 'react';
import { Calendar, Add } from '@renderer/components/ui/icons';
import {
  TaskPriority,
  type ProjectSummary,
  type SettablePriority,
  type TaskStatus,
} from '@common/types';
import {
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  EntityPill,
  NO_PROJECT,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PRIORITY_LABELS,
  PriorityIcon,
  PriorityMenu,
  resolveColor,
  ProjectPickerItems,
  StatusIcon,
  StatusMenu,
  TASK_STATUS_LABELS,
  useFormat,
} from '@renderer/components';
import { toPickerProject, useProjectChoices } from '../../hooks/use-project-options';
import { PickerSearchFilter } from '@renderer/features/search/components/picker-search';

// A task's properties as pills that open their pickers (Figma 7175:28012, 7175:28582): the create
// dialog's property bar, and anywhere else a property is a pill. Each is controlled: it shows
// `value` and reports a pick.

export function StatusPill({
  value,
  onChange,
  disabled,
}: {
  value: TaskStatus;
  onChange: (status: TaskStatus) => void;
  disabled?: boolean;
}) {
  const pill = (
    <EntityPill interactive={!disabled} glyph={<StatusIcon status={value} size={12} decorative />}>
      {TASK_STATUS_LABELS[value]}
    </EntityPill>
  );
  if (disabled) return pill;
  return <StatusMenu status={value} onStatusChange={onChange} trigger={pill} />;
}

export function PriorityPill({
  value,
  onChange,
  disabled,
  defaultOpen,
  onOpenChange,
}: {
  value: TaskPriority;
  onChange: (priority: SettablePriority) => void;
  disabled?: boolean;
  /** opens its menu as it mounts: a property just added from "+ Add" */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const pill = (
    <EntityPill
      interactive={!disabled}
      glyph={<PriorityIcon priority={value} size={12} decorative />}
      data-empty={value === TaskPriority.NONE ? '' : undefined}
    >
      {PRIORITY_LABELS[value]}
    </EntityPill>
  );
  if (disabled) return pill;
  return (
    <PriorityMenu
      priority={value}
      onPriorityChange={onChange}
      trigger={pill}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
    />
  );
}

/** A date as a pill ("Jun 26", or `placeholder` while unset), opening the date picker. */
export function DatePill({
  value,
  onChange,
  placeholder = 'Due date',
  prefix,
  disabled,
  tone,
  defaultOpen = false,
  onOpenChange,
}: {
  value: Date | null;
  onChange: (date: Date | null) => void;
  placeholder?: string;
  /** quiet words before the date: "Due", "Starts" */
  prefix?: ReactNode;
  disabled?: boolean;
  /** a due date's tone (`dueTone`): its label and glyph in `date-overdue` or `date-today` */
  tone?: 'today' | 'overdue';
  /** opens its picker as it mounts: a property just added from "+ Add" */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const { now, formatDate } = useFormat();
  const pill = (
    <EntityPill
      interactive={!disabled}
      glyph={Calendar}
      tone={value ? tone : undefined}
      prefix={value ? prefix : undefined}
    >
      {value ? formatDate(value) : placeholder}
    </EntityPill>
  );
  if (disabled) return pill;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={pill} />
      <PopoverContent size="auto" align="start" aria-label={placeholder}>
        <DatePicker
          value={value ?? undefined}
          today={now}
          onChange={(date) => {
            onChange(date ?? null);
            setOpen(false);
          }}
          onClear={
            value
              ? () => {
                  onChange(null);
                  setOpen(false);
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The project as a pill (its folder in its colour), or "+ Project", opening the project picker.
 * `value` is the project as the task or note carries it (its `project` summary), so the pill draws
 * it whatever its status, though the picker offers only open projects.
 */
export function ProjectPill({
  value,
  onChange,
  disabled,
  placeholder = 'Project',
  placeholderGlyph = Add,
  defaultOpen = false,
  onOpenChange,
}: {
  /** the glyph of the pill while there is no project: "+" by default */
  placeholderGlyph?: ComponentProps<typeof EntityPill>['glyph'];
  value: ProjectSummary | null;
  /** the project picked, as a summary to draw until the task or note is read again; null for none */
  onChange: (project: ProjectSummary | null) => void;
  disabled?: boolean;
  /** the "+" pill's words while there is no project: "Project", "Add to project" */
  placeholder?: string;
  /** opens its picker as it mounts: a property just added from "+ Add" */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const pill = value ? (
    <EntityPill
      interactive={!disabled}
      entity={{
        type: 'project',
        title: value.title,
        color: resolveColor(value.color, 'blue') ?? 'blue',
      }}
    />
  ) : (
    <EntityPill interactive={!disabled} glyph={placeholderGlyph} data-empty="">
      {placeholder}
    </EntityPill>
  );
  if (disabled) return pill;
  return (
    <PickerSearchFilter>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger render={pill} />
        <DropdownMenuContent width="lg" align="start" aria-label="Project">
          <ProjectPillItems
            value={value}
            onPick={(project) => {
              onChange(project);
              setOpen(false);
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </PickerSearchFilter>
  );
}

// the pill's menu: the projects it offers, loaded as it opens, and what search finds
function ProjectPillItems({
  value,
  onPick,
}: {
  value: ProjectSummary | null;
  onPick: (project: ProjectSummary | null) => void;
}) {
  const { projects, searching } = useProjectChoices();
  return (
    <ProjectPickerItems
      projects={projects.map(toPickerProject)}
      searching={searching}
      value={value?.id ?? NO_PROJECT}
      // a row of the menu drawn here
      onValueChange={(id) => onPick(projects.find((project) => project.id === id) ?? null)}
    />
  );
}
