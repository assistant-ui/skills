---
name: markdown
description: "Renders assistant text as markdown in assistant-ui: the installable MarkdownText element, MarkdownTextPrimitive from @assistant-ui/react-markdown, and StreamdownTextPrimitive from @assistant-ui/react-streamdown. Use when messages show raw markdown, or when adding Shiki or Prism highlighting, KaTeX math, Mermaid diagrams, custom links, images or code headers, and when streaming long answers feels slow or flickers. For the message layout around the text use primitives; for charts and widgets the model composes use generative-ui."
license: MIT
---

# assistant-ui markdown

A markdown renderer reads the current text part from context and re-parses it as it streams. You place it in the `text` branch of a message; it takes no text prop.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick a renderer

| Renderer | Choose it when |
| --- | --- |
| `MarkdownText`, the installed element | Default. You own the file, and the styled `Thread` already uses it. |
| `MarkdownTextPrimitive` | You want your own tags or no Tailwind. It is what the element is built on. |
| `StreamdownTextPrimitive` | You want half-written markdown repaired while it streams, finished blocks left untouched, and code, math and Mermaid as ready-made plugins, and accept a larger bundle. |

Use one renderer per text part.

## Set up MarkdownText

```bash
npx shadcn@latest add @assistant-ui/markdown-text
```

The command needs the `@assistant-ui` entry in `components.json`, or a Base UI project gets the Radix version; see [elements](../elements/SKILL.md#install).

If you use the styled `Thread`, it is already installed and wired. In a message of your own:

```tsx title="components/message-text.tsx"
"use client";

import { MessagePrimitive } from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";

export function AssistantMessageContent() {
  return (
    <MessagePrimitive.Parts>
      {({ part }) => {
        if (part.type === "text") return <MarkdownText />;
        return null;
      }}
    </MessagePrimitive.Parts>
  );
}
```

It covers GitHub-flavored markdown and gives code blocks a language label and a copy button. Highlighting, math and Mermaid are off until you add them.

## Customize it

`MarkdownText` takes three props, each merged onto its defaults:

```tsx title="components/chat-markdown.tsx"
"use client";

import type { ComponentProps } from "react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { MermaidDiagram } from "@/components/assistant-ui/elements/mermaid-diagram.aui";
import { SyntaxHighlighter } from "@/components/assistant-ui/elements/shiki-highlighter.aui";

const components = {
  SyntaxHighlighter,
  a: (props: ComponentProps<"a">) => (
    <a {...props} className="underline" target="_blank" rel="noreferrer" />
  ),
};
const componentsByLanguage = {
  mermaid: { SyntaxHighlighter: MermaidDiagram },
};
const imageOrigins = ["https://cdn.example.com"];

export function ChatMarkdown() {
  return (
    <MarkdownText
      components={components}
      componentsByLanguage={componentsByLanguage}
      imageOrigins={imageOrigins}
    />
  );
}
```

```bash
npx shadcn@latest add @assistant-ui/shiki-highlighter @assistant-ui/mermaid-diagram
```

- `components` replaces HTML tags, plus two extra slots for fenced code: `SyntaxHighlighter` and `CodeHeader`. A tag you replace loses its default classes.
- `componentsByLanguage` replaces those two slots for one fence language.
- `imageOrigins` lists the origins whose images load on their own.

The styled `Thread` and `Reasoning` render `<MarkdownText />` without props. To change them, edit the copied `markdown-text.tsx` instead: add entries to its `defaultComponents` map and props to the `MarkdownTextPrimitive` inside. Remark and rehype plugins, and so math, always need that edit.

## Rules

**Render it only inside a text or reasoning part.** For a markdown string from anywhere else, such as a tool result, use `react-markdown` directly.

**Treat model output as untrusted.** HTML in the markdown shows as text and does not run. If you add `rehype-raw`, add `rehype-sanitize` after it. A model can also leak data through an image URL, so `MarkdownText` asks before loading an image from an origin you have not listed. `MarkdownTextPrimitive` and `StreamdownTextPrimitive` load every image until you restrict them.

**Define component maps at module level.** An inline function in `components` is a new component type on every render, which remounts that part of the message: selections, open details and highlighted code are lost.

**Keep `defer` fixed.** Changing it after mount remounts the rendered markdown.

**`preprocess` sees unfinished text.** It runs on every update, on the part of the text revealed so far, so it must cope with a missing closing delimiter.

## Gotchas

**Raw `**bold**` in the message.** The `text` branch renders `part.text` or `MessagePartPrimitive.Text`. Return `<MarkdownText />` there. User messages are plain text on purpose; give them the same branch if you want markdown.

**Code has no colors.** No `SyntaxHighlighter` is registered. If only one language stays plain, see [syntax-highlighting](./references/syntax-highlighting.md).

**`$x^2$` shows as text, or prices turn into formulas.** Math needs plugins and the KaTeX stylesheet, and `$` needs escaping for currency. See [latex-mermaid](./references/latex-mermaid.md).

**Mermaid flickers or errors while streaming.** The import misses the `.aui` suffix. Only `mermaid-diagram.aui` waits for the part to finish.

**No streaming dot.** It comes from `@assistant-ui/react-markdown/styles/dot.css` and needs the class `aui-md` on the renderer. The installed element has both.

## References

- [markdown-text](./references/markdown-text.md): building on `MarkdownTextPrimitive`, replacing tags and code headers, images and links, smoothing and performance.
- [syntax-highlighting](./references/syntax-highlighting.md): Shiki or Prism, themes, languages, highlighting outside messages.
- [latex-mermaid](./references/latex-mermaid.md): KaTeX setup, delimiters that models emit, currency, Mermaid diagrams.
- [streamdown](./references/streamdown.md): the Streamdown renderer, its plugins, Tailwind sources, security options.

## Related skills

- [primitives](../primitives/SKILL.md): message parts, grouping and layout around the text.
- [elements](../elements/SKILL.md): installing and updating the copied files.
