# Grouping parts

`MessagePrimitive.GroupedParts` wraps neighbouring parts in shared UI: a collapsible chain of thought, a stack of tool calls, a list of sources. Use it instead of `MessagePrimitive.Parts` whenever parts need a common container.

## Chain of thought

`groupPartByType` maps a part type to a path of group names. Adjacent parts whose paths share a prefix fall into the same group, so reasoning and tool calls that alternate stay in one section, and the text that follows closes it.

```tsx title="components/assistant-message.tsx"
"use client";

import { groupPartByType, MessagePrimitive } from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/assistant-ui/elements/reasoning.aui";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from "@/components/assistant-ui/elements/tool-group.aui";

const groupBy = groupPartByType({
  reasoning: ["group-thought", "group-reasoning"],
  "tool-call": ["group-thought", "group-tool"],
  "standalone-tool-call": [],
});

export function AssistantMessage() {
  return (
    <MessagePrimitive.Root>
      <MessagePrimitive.GroupedParts groupBy={groupBy}>
        {({ part, children }) => {
          switch (part.type) {
            case "group-thought":
              return <div className="my-2">{children}</div>;
            case "group-reasoning": {
              const running = part.status.type === "running";
              return (
                <ReasoningRoot streaming={running}>
                  <ReasoningTrigger active={running} />
                  <ReasoningContent aria-busy={running}>
                    <ReasoningText>{children}</ReasoningText>
                  </ReasoningContent>
                </ReasoningRoot>
              );
            }
            case "group-tool":
              return (
                <ToolGroupRoot>
                  <ToolGroupTrigger
                    count={part.indices.length}
                    active={part.status.type === "running"}
                  />
                  <ToolGroupContent>{children}</ToolGroupContent>
                </ToolGroupRoot>
              );
            case "text":
              return <MarkdownText />;
            case "reasoning":
              return <Reasoning {...part} />;
            case "tool-call":
              return part.toolUI ?? <ToolFallback {...part} />;
            case "data":
              return part.dataRendererUI;
            case "indicator":
              return <span role="status">Working</span>;
            default:
              return null;
          }
        }}
      </MessagePrimitive.GroupedParts>
    </MessagePrimitive.Root>
  );
}
```

The components come from `npx shadcn@latest add @assistant-ui/markdown-text @assistant-ui/reasoning @assistant-ui/tool-fallback @assistant-ui/tool-group`; the styled `Thread` element already contains this setup.

## What the function receives

It runs once per group, once per part, and once for the indicator. Everything arrives as `part`; switch on `part.type`.

- **A group** has the type you named, which must start with `group-`. `children` is its content, already rendered. Beside `type` it has `status` (running while any member runs, otherwise the last member's), `counts` (`running`, `complete`, `incomplete`, `requiresAction`), `indices`, and `timing` with `startedAt` and `completedAt` when members carry timing.
- **A part** is the same object `MessagePrimitive.Parts` passes. Render the part itself and never `children`, which throws an error under a part. As with `Parts`, `null` falls back to the registered tool or data UI and `<></>` suppresses it.
- **The indicator** has the type `"indicator"` and nothing else. By default (`indicator="no-text"`) it appears while the message runs and has no parts, or ends in something other than text or reasoning, so it covers the wait after a tool call. The other values are `"empty"`, `"always"` and `"never"`.

Unlike `Parts`, `GroupedParts` does not send an empty text part before the first token. Render the indicator, or the message is blank until then.

## Keys that groupPartByType accepts

| Key | Matches |
| --- | --- |
| `reasoning`, `text`, `source`, `tool-call`, any other part type | That type |
| `tool-call:<name>` | Calls to one tool; wins over `tool-call` |
| `standalone-tool-call` | Tool UIs that need the user's attention; wins over both |

A type missing from the map stays ungrouped, and `[]` says so explicitly.

`standalone-tool-call` covers human-in-the-loop tools, generative UI, MCP apps, and tools registered with `display: "standalone"`. Without that key they fall under `tool-call` and end up inside a collapsed section, where a question to the user goes unseen. Keep the `[]` entry, as above. A group can also check `part.counts.requiresAction > 0` and force itself open.

## Your own groupBy

Write a function when the group depends on data. It gets the part and returns a path, `[]`, or `null`:

```tsx
import { MessagePrimitive } from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";

export function ResearchParts() {
  return (
    <MessagePrimitive.GroupedParts
      groupBy={(part) =>
        "parentId" in part && part.parentId
          ? [`group-parent-${part.parentId}`]
          : []
      }
    >
      {({ part, children }) => {
        if (part.type.startsWith("group-parent-"))
          return <section className="border-l pl-3">{children}</section>;
        if (part.type === "text") return <MarkdownText />;
        return null;
      }}
    </MessagePrimitive.GroupedParts>
  );
}
```

`groupPartByType` carries a fingerprint, so it is safe to call it inline. An inline function has none and rebuilds the tree on every render; define it at module level when it needs nothing from the component.

Grouping is adjacent only. When the same path appears again after an unrelated part, it starts a new group.

## Rendering tool calls outside the group

To keep reasoning collapsed and show each tool call as its own row, map both tool keys to `[]`:

```ts
import { groupPartByType } from "@assistant-ui/react";

export const flatTools = groupPartByType({
  reasoning: ["group-reasoning"],
  "tool-call": [],
  "standalone-tool-call": [],
});
```

For very long agent answers, the same `groupBy` works with virtualized rows; see [styling](./styling.md#virtualization).
