# Standalone elements

Standalone elements take everything through props. They never read an assistant-ui runtime, so they work in a tool's `render`, a dashboard, a static page or a test.

Every entry in the files below has the registry item, its import, a usage with the required props, and the props whose meaning is easy to get wrong. The full type is in your copied file.

| File | Elements for |
| --- | --- |
| [standalone-messages.md](./standalone-messages.md) | waiting and reasoning, message bubbles, message actions, errors and stopped runs |
| [standalone-tools.md](./standalone-tools.md) | tool calls, terminal output, diffs, file trees, permissions, MCP forms |
| [standalone-knowledge.md](./standalone-knowledge.md) | web search, sources, citations, documents, images, maps |
| [standalone-output.md](./standalone-output.md) | tables, charts, media, previews, diagrams, math, reports |
| [standalone-agents.md](./standalone-agents.md) | plans, todos, tasks, approvals, questions, traces, cost |
| [standalone-thread.md](./standalone-thread.md) | composers, model and context pickers, voice, chat screens, thread search, app chrome |

Each element also has a page with a live demo at `https://www.assistant-ui.com/elements/<slug>`; the [catalog](./catalog.md) has the slugs.

## Rules that apply to all of them

- **Install** with the item name: `npx shadcn@latest add @assistant-ui/elements-agent-plan`. The file lands in `components/assistant-ui/elements/`. The registry setup is in [SKILL.md](../SKILL.md#install).
- **State is yours.** `open`, `selectedId`, `query`, `state` and similar props are controlled. An element reports a change through its callback and does not apply it.
- **Reveal counts.** `visibleCount`, `visibleSteps`, `visibleResults` and `visibleWords` show the first N items so you can reveal them as they stream. To show everything, pass the array's length.
- **`cycle`** is part of the row keys and only replays the entrance animation. Pass `0` unless you want a replay.
- **Pass every callback the design needs.** Without its callback, most elements hide the control or draw it as plain text. A few still draw a button that does nothing: Retry, Reconnect, Continue, Restore, Upgrade and similar primary actions. So a dead button usually means a missing callback.
- **Strings are finished text.** `elapsed`, `cost`, `eta`, `savedAt`, `value` and `delta` are printed as given, so format them first.
- **Remote media is blocked until you allow its origin** through `imageOrigins` or `mediaOrigins`, because the URL usually comes from a model.
- **`className` and other `div` props** go to the root element. `ToolCall`, `ToolTimeline`, `ReasoningPanel`, `RunActivity`, `Sources`, `VoiceOrb`, `MermaidDiagram` and the context display presets accept `className` only.

## Render one from a tool call

Put the element in the `render` of a toolkit entry. `args` is parsed from JSON that is still arriving, so any field can be missing on early renders even though its type says otherwise. Default every field.

```tsx title="app/toolkit.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";
import { TodoList } from "@/components/assistant-ui/elements/todo-list";
import { z } from "zod";

export const toolkit = defineToolkit({
  update_todos: {
    type: "frontend",
    description: "Replace the visible working list with the current plan.",
    display: "standalone",
    parameters: z.object({
      items: z.array(
        z.object({
          id: z.string(),
          text: z.string(),
          status: z.enum(["pending", "active", "done", "failed", "cancelled"]),
        }),
      ),
    }),
    execute: async ({ items }) => ({ count: items.length }),
    render: ({ args }) => (
      <TodoList
        items={(args.items ?? []).filter(
          (item) => item?.id && item.text && item.status,
        )}
      />
    ),
  },
});
```

`display: "standalone"` keeps the element out of the collapsed tool group in `Thread`. Without it the user has to open "1 tool call" to see it. Human tools are always standalone.

Register the toolkit once on the provider:

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { toolkit } from "./toolkit";

const config = AuiConfig({ tools: Tools({ toolkit }) });

export function Assistant() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <div className="h-dvh">
        <Thread />
      </div>
    </AssistantRuntimeProvider>
  );
}
```

The kinds of tools and how their definitions reach the model are in [toolkits](../../tools/references/toolkits.md).

## Answer a tool call from an element

An approval arrives as the `approval` prop and is answered with `respondToApproval`. Buttons are valid only while `approval.approved` is `undefined`. Until the request arrives there is nothing to approve, so render nothing.

```tsx title="components/delete-records-ui.tsx"
"use client";

import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import {
  ApprovalCard,
  type ApprovalState,
} from "@/components/assistant-ui/elements/approval-card";

type DeleteArgs = { count?: number; table?: string };

export const DeleteRecordsUI: ToolCallMessagePartComponent<
  DeleteArgs,
  unknown
> = ({ args, approval, respondToApproval, result }) => {
  if (!approval && result === undefined) return null;

  let state: ApprovalState = result === undefined ? "running" : "done";
  if (approval?.approved === false) state = "denied";
  else if (approval && approval.approved === undefined) state = "request";

  return (
    <ApprovalCard
      state={state}
      variant="destructive"
      title={`Delete ${args.count ?? "some"} records`}
      subtitle={args.table ?? ""}
      allowOnceLabel="Delete"
      onAllowOnce={() => void respondToApproval({ approved: true })}
      onDeny={() => void respondToApproval({ approved: false })}
    />
  );
};
```

A question is a `type: "human"` tool: pass `onConfirm={(ids) => addResult({ selected: ids })}` to `OptionList` while `status.type` is `"requires-action"`, and `choice={result?.selected}` afterwards so that the answer survives a reload. Backend gates, approval options and resuming the run are in [human-in-loop](../../tools/references/human-in-loop.md).

`ToolFallback` in `Thread` already draws approvals and questions for tools without a UI, so build one of these only for a specific look.

## Match the look in your own components

`elements-surfaces` exports the class strings the elements share: `paper` and `floating` for cards, `field` for wells and inputs, `ghostButton`, `inkButton`, `mono` and `live`, plus `ShimmerLabel` for streaming labels.

```tsx
import { cn } from "@/lib/utils";
import {
  inkButton,
  paper,
  ShimmerLabel,
} from "@/components/assistant-ui/elements/surfaces";

export function SyncCard({ onStop }: { onStop: () => void }) {
  return (
    <div className={cn(paper, "flex items-center gap-3 rounded-2xl p-4")}>
      <ShimmerLabel className="text-sm">Syncing</ShimmerLabel>
      <button
        type="button"
        onClick={onStop}
        className={cn(inkButton, "h-8 rounded-full px-3 text-xs")}
      >
        Stop
      </button>
    </div>
  );
}
```

Editing `surfaces.tsx` restyles every element that uses it. The elements' links are made safe with `safeHref` from `components/assistant-ui/utils/href.ts`; use it for model URLs in your own components too.
