# Math and Mermaid

Both are off by default. This page covers `MarkdownText` and `MarkdownTextPrimitive`; for Streamdown, math and Mermaid are plugins, see [streamdown](./streamdown.md).

## Math with KaTeX

```bash
npm install katex rehype-katex remark-math
```

Import the stylesheet once, for example in the root layout. Without it, every formula appears twice, as unstyled text:

```tsx title="app/layout.tsx"
import "katex/dist/katex.min.css";
```

The plugins go on `MarkdownTextPrimitive`. With the installed element, that is inside `components/assistant-ui/elements/markdown-text.tsx`, because `MarkdownText` has no prop for them. Add the three marked props and keep the rest of the file:

```tsx title="components/assistant-ui/elements/markdown-text.tsx"
import {
  escapeCurrencyDollars,
  MarkdownTextPrimitive,
  normalizeMathDelimiters,
} from "@assistant-ui/react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const preprocess = (text: string) =>
  escapeCurrencyDollars(normalizeMathDelimiters(text));

export function MarkdownText() {
  return (
    <MarkdownTextPrimitive
      className="aui-md"
      defer
      remarkPlugins={[remarkGfm, remarkMath]} // added: remarkMath
      rehypePlugins={[rehypeKatex]} // added
      preprocess={preprocess} // added
    />
  );
}
```

### Why preprocess

`remark-math` understands `$inline$`, a display block with `$$` on lines of its own, and a fenced `math` block. Models write other forms, and prices use the same sign:

| Model output | After `preprocess` |
| --- | --- |
| `\(x^2\)` | `$x^2$` |
| `\[E = mc^2\]` | `$$E = mc^2$$` |
| `[/inline]x[/inline]`, `[/math]x[/math]` | `$x$`, `$$x$$` |
| `costs $5 and $10` | `costs \$5 and \$10` |

- `normalizeMathDelimiters` handles the first three. Its two halves, `rewriteLatexBracketDelimiters` and `rewriteCustomMathTags`, are exported separately.
- A display formula written on one line, `$$E = mc^2$$` or `\[E = mc^2\]`, renders at inline size and is not centered. It becomes a display block only when the delimiters stand on their own lines, so ask the model for that form.
- `escapeCurrencyDollars` escapes a `$` that starts an amount and leaves math such as `$2x+3$` alone. Run it last, as above.
- Both leave code spans and code blocks untouched.
- Define `preprocess` at module level, so its identity is stable.

An inline formula appears once its closing delimiter has arrived. A display block renders from its opening `$$` on, so while it streams, KaTeX shows the unfinished source in red. Mute that:

```css
[data-status="running"] .katex-error {
  color: inherit !important;
}
```

## Mermaid

```bash
npx shadcn@latest add @assistant-ui/mermaid-diagram
```

```tsx title="components/diagram-markdown.tsx"
"use client";

import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { MermaidDiagram } from "@/components/assistant-ui/elements/mermaid-diagram.aui";

const componentsByLanguage = {
  mermaid: { SyntaxHighlighter: MermaidDiagram },
};

export function DiagramMarkdown() {
  return <MarkdownText componentsByLanguage={componentsByLanguage} />;
}
```

For the styled `Thread`, set the same `componentsByLanguage` on `MarkdownTextPrimitive` inside `markdown-text.tsx`.

- The `.aui` version shows a skeleton while the message part streams and draws the diagram once at the end. It works out the streaming state itself.
- Colors come from the theme's CSS variables, and an expand button opens a zoomable view.
- It draws flowcharts, sequence, class, state and entity-relationship diagrams and XY charts. It uses `beautiful-mermaid`, not the full `mermaid` library, so for anything else, such as a Gantt chart, it shows the source. If you need the rest, use Streamdown's Mermaid plugin.

For a diagram from your own state, import `MermaidDiagram` from `mermaid-diagram`, without `.aui`, and pass `code` and `streaming`.
