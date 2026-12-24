# Message content

`MessagePrimitive.Parts` turns a message's content parts into UI. Use it when parts render one by one, and `MessagePrimitive.GroupedParts` when neighbouring parts share a wrapper ([part-grouping](./part-grouping.md)). Both hand your function the same `part`.

## Contents

- [Part types](#part-types)
- [A full renderer](#a-full-renderer)
- [How tool and data UIs resolve](#how-tool-and-data-uis-resolve)
- [The components map](#the-components-map)
- [Text and smoothing](#text-and-smoothing)
- [Loading and empty answers](#loading-and-empty-answers)
- [Errors](#errors)
- [Keeping part state while streaming](#keeping-part-state-while-streaming)

## Part types

| `part.type` | Fields you render | Without a renderer |
| --- | --- | --- |
| `text` | `text` | `Parts` without children renders a `<p>` |
| `reasoning` | `text`, `unstable_redacted` | nothing |
| `image` | `image` (URL or data URL), `filename` | `Parts` without children renders an `<img>` |
| `file` | `data`, `mimeType`, `filename`, `sourceType` | nothing |
| `source` | `sourceType`: `"url"` has `url` and `title`, `"document"` has `title` and `mediaType` | nothing |
| `tool-call` | `toolName`, `args`, `result`, `status`, `toolUI` | the registered tool UI |
| `data` | `name`, `data`, `dataRendererUI` | the registered data renderer |
| `generative-ui` | `spec` | nothing |

Audio, video and PDFs are `file` parts; branch on `mimeType`. A file's `data` can be base64, a data URL, an `http(s)` URL, or a storage id when `sourceType` is `"id"`, so do not put it straight into `href`. The installed `file` element exports `getFileHref(data, mimeType, sourceType)` for that. Anything specific to your app travels as a `data` part with its own `name`.

## A full renderer

```tsx title="components/assistant-parts.tsx"
"use client";

import { MessagePrimitive } from "@assistant-ui/react";
import { File } from "@/components/assistant-ui/elements/file";
import { Image } from "@/components/assistant-ui/elements/image";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { Reasoning } from "@/components/assistant-ui/elements/reasoning.aui";
import { Sources } from "@/components/assistant-ui/elements/sources.aui";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

export function AssistantParts() {
  return (
    <MessagePrimitive.Parts>
      {({ part }) => {
        switch (part.type) {
          case "text":
            return <MarkdownText />;
          case "reasoning":
            return <Reasoning {...part} />;
          case "tool-call":
            return part.toolUI ?? <ToolFallback {...part} />;
          case "data":
            return part.dataRendererUI;
          case "source":
            return <Sources {...part} />;
          case "file":
            return <File {...part} />;
          case "image":
            return <Image {...part} />;
          default:
            return null;
        }
      }}
    </MessagePrimitive.Parts>
  );
}
```

The elements come from `npx shadcn@latest add @assistant-ui/markdown-text @assistant-ui/reasoning @assistant-ui/tool-fallback @assistant-ui/sources @assistant-ui/file @assistant-ui/image`. Renderers that read the part from context, such as `MarkdownText`, take no text prop.

For a part renderer of your own, read the part with `useAuiState` and return `null` from the selector when the type does not match. Never throw inside a selector.

## How tool and data UIs resolve

`part.toolUI` is the UI registered for `part.toolName` in a toolkit, or `null`. `part.dataRendererUI` is the same for a data part's `name`. Returning `null` from your function renders the registered UI anyway, so these two differ:

| You return | Tool call or data part shows |
| --- | --- |
| `null` | the registered UI, if there is one |
| `<></>` | nothing |

Register tool UIs in a toolkit rather than switching on `toolName` here ([tools](../../tools/SKILL.md)).

A tool-call `part` also carries the actions a custom UI needs: `addResult`, `resume` and `respondToApproval`.

## The components map

`<MessagePrimitive.Parts components={...} />` is the other form: one component per part type. Pick it when each type has a fixed component and no per-part logic, and pick the render function otherwise. The two cannot be combined.

```tsx
import { MessagePrimitive } from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

const components = {
  Text: MarkdownText,
  tools: { Fallback: ToolFallback },
};

export function MappedParts() {
  return <MessagePrimitive.Parts components={components} />;
}
```

Keys: `Text`, `Reasoning`, `Image`, `File`, `Source`, `Quote`, `Empty`, `tools` (`by_name` and `Fallback`, or `Override`), `data` (`by_name`, `Fallback`) and `generativeUI` (`components`, `Fallback`). A tool call goes to `tools.Override`, else the toolkit's UI, else `tools.by_name`, else the MCP app renderer, else `tools.Fallback`. A registered toolkit UI therefore wins over `by_name`.

Define the map outside the component. A new inline component type on each render remounts every part.

`generative-ui` parts need an allowlist of components, passed as `generativeUI.components` here or to `<MessagePrimitive.GenerativeUI components={...} />` in a render function. An unknown component name throws unless you give a `Fallback`. See [generative-ui](../../generative-ui/SKILL.md).

## Text and smoothing

`MessagePartPrimitive.Text` renders a `span` with `data-status` and reveals streamed text smoothly. It renders plain text, so add `whitespace-pre-wrap` or use [markdown](../../markdown/SKILL.md). Tune or disable the reveal with `smooth`:

```tsx
import { MessagePartPrimitive } from "@assistant-ui/react";

export function PlainText() {
  return (
    <MessagePartPrimitive.Text
      component="p"
      className="whitespace-pre-wrap"
      smooth={{ drainMs: 400, maxCharsPerFrame: 30 }}
    />
  );
}
```

`drainMs` (250) is the time to reveal the backlog, `maxCharIntervalMs` (5) the slowest pace, `maxCharsPerFrame` and `minCommitMs` limit work per frame. Smoothing turns itself off for readers who prefer reduced motion.

`MessagePartPrimitive.InProgress` renders its children only while the part streams, and `MessagePartPrimitive.Image` renders the part's image as an `img`; pass `alt`.

## Loading and empty answers

While an answer is running and has no parts yet, `Parts` calls your function once with an empty text part whose status is `running`. A text renderer with a caret therefore shows a loading state for free. To draw something else, test for it:

```tsx
import { MessagePartPrimitive, MessagePrimitive } from "@assistant-ui/react";

export function PartsWithLoader() {
  return (
    <MessagePrimitive.Parts>
      {({ part }) => {
        if (part.type !== "text") return null;
        if (part.text === "" && part.status?.type === "running")
          return <p role="status">Thinking</p>;
        return <MessagePartPrimitive.Text />;
      }}
    </MessagePrimitive.Parts>
  );
}
```

That call happens only before the first part. For an indicator that also appears after a tool call, use the `indicator` part of `GroupedParts`.

## Errors

`MessagePrimitive.Error` renders its children when the message ended with an error. `ErrorPrimitive.Root` adds `role="alert"`, and `ErrorPrimitive.Message` prints the error text, or your children instead:

```tsx
import {
  ActionBarPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
} from "@assistant-ui/react";

export function MessageError() {
  return (
    <MessagePrimitive.Error>
      <ErrorPrimitive.Root className="border-destructive rounded-md border p-3">
        <ErrorPrimitive.Message>Something went wrong.</ErrorPrimitive.Message>
        <ActionBarPrimitive.Reload>Try again</ActionBarPrimitive.Reload>
      </ErrorPrimitive.Root>
    </MessagePrimitive.Error>
  );
}
```

`ErrorPrimitive.Root` always renders its box, so keep the `MessagePrimitive.Error` wrapper. A stopped answer (`reason: "cancelled"`) is not an error and does not show here.

With Assistant Cloud, a reply that another tab is still writing also arrives here with `data-run-state="in-progress"` and `role="status"`; style that attribute as a notice rather than a failure, and offer `ActionBarPrimitive.RefreshRun`.

## Keeping part state while streaming

Parts are keyed by `toolCallId` for tool calls and by `id` for the others, when that id is unique among parts of the same type in the message. Without one the key is the type and position. If your own runtime inserts or reorders parts, give them stable ids, or an open disclosure closes when its position changes.
