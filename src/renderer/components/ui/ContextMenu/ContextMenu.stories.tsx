import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  CopyAsMarkdown,
  OpenExternal,
  Notes,
  ProjectAction,
  LinkTo,
  Favorite,
  Delete,
} from '../icons';
import { Flex } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { Icon } from '../Icon';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from './ContextMenu';

const meta = {
  title: 'UI/ContextMenu',
  component: ContextMenu,
  decorators: [
    (Story) => (
      <div style={{ minHeight: 320 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ContextMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Right-click the note row: the note's menu (no "…" button on the row). */
export const NoteRow: Story = {
  render: (args) => (
    <ContextMenu {...args}>
      <ContextMenuTrigger
        // a trigger draws no box of its own: this story's row is its own div, given as `render`
        render={<div />}
        style={{
          width: 420,
          height: 48,
          padding: '0 12px',
          borderRadius: 'var(--radius-md)',
          background: 'var(--row-selected)',
        }}
      >
        <Flex align="center" gap="2" style={{ height: '100%' }}>
          <Icon icon={Notes} style={{ color: 'var(--muted-foreground)' }} />
          <Text tone="strong">Q3 planning notes</Text>
          <Text size="xs" tone="subtle" style={{ marginLeft: 'auto' }}>
            Right-click me
          </Text>
        </Flex>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem icon={OpenExternal} shortcut="↵">
          Open note
        </ContextMenuItem>
        <ContextMenuItem icon={Favorite} shortcut="f">
          Favorite
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger icon={LinkTo}>Change link</ContextMenuSubTrigger>
          <ContextMenuSubContent width="sm">
            <ContextMenuItem>Ship onboarding</ContextMenuItem>
            <ContextMenuItem>Mitchell / Jesse 1:1</ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger icon={ProjectAction}>Change project</ContextMenuSubTrigger>
          <ContextMenuSubContent width="sm">
            <ContextMenuItem>DevBrain app</ContextMenuItem>
            <ContextMenuItem>Website</ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuItem icon={CopyAsMarkdown}>Copy as Markdown</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem icon={Delete} variant="destructive">
          Move to trash
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ),
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it opens and closes with no growth, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...NoteRow, globals: { motion: 'reduce' } };
