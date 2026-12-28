import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { CodeBlock } from '@renderer/components/editor/CodeBlock';
import { toast } from '@renderer/components/ui/Toast';
import { CODE_LANGUAGES, languageLabel, languageValue } from './code-languages';
import { DocumentCodeBlock } from './extensions/code-block';

// a code block as the design system's CodeBlock; while editing, its label picks the language.
// Copy puts the code on the clipboard as it is, in a read-only text too
function CodeBlockNodeView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const language = (node.attrs.language as string | null) ?? null;
  return (
    <NodeViewWrapper>
      <CodeBlock
        languageLabel={languageLabel(language)}
        language={languageValue(language)}
        languages={CODE_LANGUAGES}
        onLanguageChange={
          editor.isEditable ? (value) => updateAttributes({ language: value || null }) : undefined
        }
        onCopy={() =>
          navigator.clipboard.writeText(node.textContent).catch((error: unknown) => {
            toast({ tone: 'error', title: "Couldn't copy the code" });
            throw error;
          })
        }
      >
        <NodeViewContent<'code'> as="code" />
      </CodeBlock>
    </NodeViewWrapper>
  );
}

export const CodeBlockView = DocumentCodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});
