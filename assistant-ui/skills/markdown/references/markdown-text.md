# Building on MarkdownTextPrimitive

`MarkdownTextPrimitive` from `@assistant-ui/react-markdown` wraps `react-markdown`: it reads the text part, reveals it smoothly, parses it, and renders tags with your components. The installed `MarkdownText` is one configuration of it. Use the primitive for your own.

```bash
npm install @assistant-ui/react-markdown remark-gfm
```

```tsx title="components/plain-markdown.tsx"
"use client";

import "@assistant-ui/react-markdown/styles/dot.css";
import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from "@assistant-ui/react-markdown";
import type { ComponentProps } from "react";
import remarkGfm from "remark-gfm";

function Code({ className, ...props }: ComponentProps<"code">) {
  const isBlock = useIsMarkdownCodeBlock();
  return <code className={isBlock ? className : "inline-code"} {...props} />;
}

function CodeHeader({ language, code }: Omit<CodeHeaderProps, "node">) {
  return (
    <div className="code-header">
      <span>{language}</span>
      <button type="button" onClick={() => navigator.clipboard.writeText(code)}>
        Copy
      </button>
    </div>
  );
}

const components = memoizeMarkdownComponents({ code: Code, CodeHeader });

export function PlainMarkdown() {
  return (
    <MarkdownTextPrimitive
      className="aui-md"
      remarkPlugins={[remarkGfm]}
      components={components}
    />
  );
}
```

Tables, task lists and strikethrough need `remark-gfm`. Every `react-markdown` option except `children` passes through, including `rehypePlugins`, `urlTransform` and `skipHtml`.

## Components

- Keys are HTML tag names, plus `SyntaxHighlighter` and `CodeHeader` for fenced code. `CodeHeader` gets `language` and `code` and renders above the block; by default there is none.
- `useIsMarkdownCodeBlock()` tells a fenced block from inline code. Do not guess from `className`: a fence without a language has none.
- `memoizeMarkdownComponents` lets finished paragraphs skip rendering while the text grows. Its components re-render only when their own markdown changes and do not receive `node`. If one depends on changing app state, read that with a hook inside the component.
- Create the map at module level. It produces new component types on every call, and a new type remounts the content.

## Links and images

`react-markdown` already drops unsafe schemes such as `javascript:`. The primitive still loads any image that the model names, which tells that host the chat was opened and can carry data in the URL. Restrict it with `urlTransform`:

```tsx title="components/safe-markdown.tsx"
"use client";

import { MarkdownTextPrimitive } from "@assistant-ui/react-markdown";
import { defaultUrlTransform } from "react-markdown";

const onlyOwnImages = (url: string, key: string) =>
  key === "src" && !url.startsWith("https://cdn.example.com/")
    ? ""
    : defaultUrlTransform(url);

export function SafeMarkdown() {
  return <MarkdownTextPrimitive urlTransform={onlyOwnImages} />;
}
```

`MarkdownText` has this built in: same-page paths load, listed `imageOrigins` load, and any other image becomes a button that names the host and loads on click. An entry is a full origin, `https://cdn.example.com`; `["*"]` allows all.

## Smoothing and speed

| Prop | Default | Use |
| --- | --- | --- |
| `smooth` | `true` | Reveals text gradually. `false` shows each update at once; an object tunes it (`drainMs`, `maxCharIntervalMs`, `maxCharsPerFrame`, `minCommitMs`) |
| `defer` | `false` | Parses at low priority, so typing and scrolling stay responsive. Steps may be skipped under load; the final text always renders |

`MarkdownText` sets `defer` and keeps smoothing on, and exposes neither as a prop, so change them in the file.

If long answers are slow, take these in order:

1. Turn on `defer`.
2. Set `smooth={{ minCommitMs: 50 }}`. The reveal keeps moving, but the markdown is parsed at most every 50 ms.
3. Make sure the component map is created once.
4. Switch to [Streamdown](./streamdown.md), which parses block by block.

## The container

`className`, `containerProps` and `containerComponent` shape the wrapper, a `div` by default. Its `data-status` is `running` until the reveal has caught up, then `complete` or `incomplete`. Style the streaming state with it, for example `[data-status="running"]`.
