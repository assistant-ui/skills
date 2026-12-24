# Syntax highlighting

`MarkdownText` shows fenced code as plain text until a `SyntaxHighlighter` is registered.

| Element | Choose it when |
| --- | --- |
| `shiki-highlighter` | Default. Loads each language on demand, follows light and dark mode, and waits for the message to finish before it highlights |
| `syntax-highlighter` | The project already uses `react-syntax-highlighter` (Prism), or code should be colored while it streams |

## Shiki

```bash
npx shadcn@latest add @assistant-ui/shiki-highlighter
```

Register it in the copied `markdown-text.tsx`, so the styled `Thread` picks it up too:

```tsx title="components/assistant-ui/elements/markdown-text.tsx"
import { memoizeMarkdownComponents } from "@assistant-ui/react-markdown";
import { SyntaxHighlighter } from "@/components/assistant-ui/elements/shiki-highlighter.aui";

const defaultComponents = memoizeMarkdownComponents({
  SyntaxHighlighter,
  // keep the entries that are already in the file
});
```

Or pass it from outside, with a map defined at module level: `<MarkdownText components={highlighting} />`.

Import from `shiki-highlighter.aui`. That version reads the message part and shows plain code in the same frame until the part is complete, so nothing is highlighted twice and nothing jumps.

To change a setting, wrap it:

```tsx title="components/highlighter.tsx"
"use client";

import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { SyntaxHighlighter } from "@/components/assistant-ui/elements/shiki-highlighter.aui";

export function Highlighter({ code, language }: SyntaxHighlighterProps) {
  return (
    <SyntaxHighlighter
      code={code}
      language={language}
      theme={{ light: "vitesse-light", dark: "vitesse-dark" }}
    />
  );
}
```

- Themes default to GitHub light and dark. The colors use CSS `light-dark()`, so they follow the `color-scheme` property. If dark mode is a class, set `color-scheme: dark` on it, or code keeps its light colors.
- `delay` (150 ms) is the pause after the last change. It covers the smooth reveal, which ends slightly after the part does.
- `engine` is `"javascript"` by default and works under a Content Security Policy without `wasm-unsafe-eval`. Use `"oniguruma"` for a grammar that the JavaScript engine renders wrongly.
- `highlightLines={[2, 5]}` adds the class `highlighted` to those lines.

## Prism

```bash
npx shadcn@latest add @assistant-ui/syntax-highlighter
```

It imports from `@/components/assistant-ui/elements/syntax-highlighter`, without `.aui`, and registers the same way. Only `js`, `jsx`, `ts`, `tsx` and `python` are included; other languages render uncolored. Add them in the copied file:

```tsx title="components/assistant-ui/elements/syntax-highlighter.tsx"
import { PrismAsyncLight } from "react-syntax-highlighter";
import bash from "react-syntax-highlighter/dist/esm/languages/prism/bash";

PrismAsyncLight.registerLanguage("bash", bash);
PrismAsyncLight.registerLanguage("sh", bash);
```

It renders a light and a dark copy and hides one with Tailwind's `dark:` variant.

To build a different one, `@assistant-ui/react-syntax-highlighter` exports factories such as `makePrismAsyncLightSyntaxHighlighter({ style, customStyle })`. Factories that load every language are in `@assistant-ui/react-syntax-highlighter/full` and make the bundle much larger.

## One language only

`componentsByLanguage` overrides the highlighter or the header for one fence, and leaves the rest alone:

```tsx title="components/csv-markdown.tsx"
"use client";

import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";

function CsvTable({ code }: SyntaxHighlighterProps) {
  const rows = code.trim().split("\n");
  return (
    <table>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.split(",").map((cell, column) => (
              <td key={column}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const componentsByLanguage = { csv: { SyntaxHighlighter: CsvTable } };

export function CsvMarkdown() {
  return <MarkdownText componentsByLanguage={componentsByLanguage} />;
}
```

The key must equal the word after the three backticks, in the same case. While the message streams, `code` is incomplete, so a component like this must cope with half a row or check `s.part.status.type` first.

## Outside a message

For code from your own state, use the version without `.aui` and pass the streaming flag:

```tsx
import { SyntaxHighlighter } from "@/components/assistant-ui/elements/shiki-highlighter";

export function Snippet({ code, busy }: { code: string; busy: boolean }) {
  return <SyntaxHighlighter language="tsx" code={code} streaming={busy} />;
}
```

## When it does not work

**One language has no colors.** Shiki needs a language it knows and Prism one you registered. A fence without a language is always plain.

**Shiki code never gets colors.** The part is still `running`. If your own runtime never marks the message complete, fix that; the highlighter waits for it.

**`SyntaxHighlighter` is ignored.** A rehype plugin such as `rehype-highlight` already turned the code into markup, and that markup is kept. Use one or the other.
