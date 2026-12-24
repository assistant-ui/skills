# Streamdown

`StreamdownTextPrimitive` renders the text part with [Streamdown](https://github.com/vercel/streamdown). It splits the text into blocks and re-parses only the last one, and it completes half-written syntax such as an open `**`, so the text does not jump while it streams.

## Contents

- [Set up](#set-up)
- [Tailwind sources](#tailwind-sources)
- [Math](#math)
- [Links, images and HTML](#links-images-and-html)
- [Streaming options](#streaming-options)
- [Your own code blocks](#your-own-code-blocks)
- [When it does not work](#when-it-does-not-work)

## Set up

```bash
npm install @assistant-ui/react-streamdown streamdown
npm install @streamdown/code @streamdown/math @streamdown/mermaid katex
```

Install only the plugins you use. They are never picked up on their own; pass each one in `plugins`.

```tsx title="components/streamdown-text.tsx"
"use client";

import "katex/dist/katex.min.css";
import { StreamdownTextPrimitive } from "@assistant-ui/react-streamdown";
import { code } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";

const plugins = {
  code,
  mermaid,
  math: createMathPlugin({ singleDollarTextMath: true }),
};

export function StreamdownText() {
  return <StreamdownTextPrimitive plugins={plugins} caret="block" />;
}
```

Return `<StreamdownText />` from the `text` branch of `MessagePrimitive.Parts`, in place of `<MarkdownText />`. In the styled `Thread`, replace `MarkdownText` in `thread.aui.tsx`, and in `reasoning.aui.tsx` if you want it there too.

| Plugin | Adds |
| --- | --- |
| `@streamdown/code` | Shiki highlighting, with `shikiTheme` (GitHub light and dark by default). Version 2 needs Node.js 20 |
| `@streamdown/math` | KaTeX; import its stylesheet |
| `@streamdown/mermaid` | Mermaid diagrams, configured with the `mermaid` prop |
| `@streamdown/cjk` | Correct emphasis and links next to Chinese, Japanese and Korean text |

## Tailwind sources

Streamdown's buttons, tables and caret are Tailwind classes inside `node_modules`, which Tailwind v4 does not scan. Add a `@source` line for `streamdown` and one per plugin, relative to your stylesheet:

```css title="app/globals.css"
@import "tailwindcss";

@source "../node_modules/streamdown/dist/*.js";
@source "../node_modules/@streamdown/code/dist/*.js";
@source "../node_modules/@streamdown/math/dist/*.js";
@source "../node_modules/@streamdown/mermaid/dist/*.js";
```

In a monorepo the path needs more `../` segments. The classes use shadcn/ui color variables; without shadcn/ui, define the ones listed in Streamdown's README.

## Math

The ready-made `math` plugin only reads `$$`. Inline `$x$` stays plain text, and so does `\(x\)` after `normalizeMathDelimiters` has turned it into `$x$`. Create the plugin with `singleDollarTextMath: true`, as above, and preprocess the text:

```tsx title="components/streamdown-math.tsx"
"use client";

import {
  escapeCurrencyDollars,
  normalizeMathDelimiters,
  StreamdownTextPrimitive,
} from "@assistant-ui/react-streamdown";
import { createMathPlugin } from "@streamdown/math";

const plugins = { math: createMathPlugin({ singleDollarTextMath: true }) };

const preprocess = (text: string) =>
  escapeCurrencyDollars(normalizeMathDelimiters(text));

export function StreamdownMath() {
  return <StreamdownTextPrimitive plugins={plugins} preprocess={preprocess} />;
}
```

The helpers are the ones described in [latex-mermaid](./latex-mermaid.md#why-preprocess).

## Links, images and HTML

- **Links** to other sites open a confirmation dialog by default. Turn it off with `linkSafety={{ enabled: false }}`, or skip it for some sites with `linkSafety={{ enabled: true, onLinkCheck: (url) => url.startsWith("https://example.com/") }}`.
- **Images** load from any host by default, so a model can send data out through an image URL. Restrict them:

```tsx title="components/restricted-streamdown.tsx"
"use client";

import { StreamdownTextPrimitive } from "@assistant-ui/react-streamdown";

export function RestrictedStreamdown() {
  return (
    <StreamdownTextPrimitive
      security={{
        allowedImagePrefixes: ["https://cdn.example.com/"],
        allowedProtocols: ["https", "mailto"],
        allowDataImages: false,
        defaultOrigin: "https://example.com",
      }}
    />
  );
}
```

  `defaultOrigin` is required as soon as a prefix list is anything but `["*"]`. A prefix has to be a full origin such as `https://example.com/`. `"https://"` alone matches nothing, so `allowedLinkPrefixes: ["https://"]` would block every web link.
- **HTML** in the text is rendered after sanitizing. `allowedTags={{ mention: ["user_id"] }}` lets a custom tag through. Do not allow `iframe`, `object`, `embed` or a `style` attribute.

Your own `rehypePlugins` run after the sanitizer, so they can add unsafe markup back.

## Streaming options

| Prop | Default | Use |
| --- | --- | --- |
| `mode` | `"streaming"` | `"static"` renders finished text in one pass, for a page of old messages |
| `defer` | `false` | Parses at low priority. Do not change it after mount |
| `smooth` | `false` | assistant-ui's gradual reveal, on top of block streaming |
| `animated` | `false` | Streamdown's word-by-word fade. Import `streamdown/styles.css` for it |
| `caret` | none | `"block"` or `"circle"` at the end of the text while it streams |
| `parseIncompleteMarkdown` | on | `false` shows unfinished syntax as written |
| `controls` | `true` | `false`, or an object such as `{ table: false }`, removes the copy, download and zoom buttons |

Use `smooth` or `animated`, not both.

## Your own code blocks

`components` takes HTML tags plus the same `SyntaxHighlighter` and `CodeHeader` slots as `MarkdownTextPrimitive`, and `componentsByLanguage` works the same way, so highlighters written for one work in the other. As soon as you set one of them, your components draw all fenced code, and the copy and download buttons of Streamdown's own code block are gone.

Setting only `components.code` hands you inline and fenced code alike. Tell them apart with `useIsStreamdownCodeBlock()`.

## When it does not work

**Buttons without padding, no caret.** The `@source` lines are missing or point to the wrong folder.

**A plugin does nothing.** It is installed but not in `plugins`.

**Links ask for confirmation.** That is the default; see `linkSafety`.
