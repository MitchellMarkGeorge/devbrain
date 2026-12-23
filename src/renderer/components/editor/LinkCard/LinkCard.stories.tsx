import type { Meta, StoryObj } from '@storybook/react-vite';
import { TooltipProvider } from '../../ui/Tooltip';
import { LinkCard } from './LinkCard';

const noop = () => {};

const meta = {
  title: 'Editor/LinkCard',
  component: LinkCard,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
  args: { onOpen: noop, onCopy: noop },
} satisfies Meta<typeof LinkCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** in a text being edited: the address, then Open, Copy, Edit and Remove */
export const Editing: Story = {
  args: { href: 'https://datatracker.ietf.org/doc/html/rfc7636', onEdit: noop, onRemove: noop },
};

/** a long address is cut with "…" at the card's width */
export const LongAddress: Story = {
  args: {
    href: 'https://auth0.com/docs/get-started/authentication-and-authorization-flow/authorization-code-flow-with-pkce',
    onEdit: noop,
    onRemove: noop,
  },
};

/** in a read-only text (a synced description): no Edit or Remove */
export const ReadOnly: Story = {
  args: { href: 'https://linear.app/devbrain/issue/DEV-142' },
};
