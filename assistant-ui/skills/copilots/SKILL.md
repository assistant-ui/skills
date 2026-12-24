---
name: copilots
description: "Connects an assistant-ui assistant to the app around it. Use to steer it with useAssistantInstructions, feed live page state with useAssistantContext or aui.modelContext.register, share editable state through interactables (unstable_useInteractable, unstable_interactableTool, unstable_Interactables, artifacts, versions), let it fill a form with useAssistantForm, read or click existing UI with makeAssistantVisible, or take tools from an iframe with useAssistantFrameHost. Also when the model ignores page state or user edits. For functions the model calls use the tools skill; for UI the model composes use generative-ui."
license: MIT
---

# assistant-ui Copilots

A copilot knows what the user is looking at and can change it. These APIs add instructions, app state, and tools from the React components that own them to every request.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick the API

| The assistant should | Use |
| --- | --- |
| Know something that never depends on the client, such as policies or the text of an article | The route's own `instructions`. No client API |
| Behave a certain way on this screen | `useAssistantInstructions`: [instructions.md](./references/instructions.md) |
| Know current read-only state: page, selection, cart | `useAssistantContext`: [instructions.md](./references/instructions.md) |
| Call a function | A toolkit: [tools](../tools/SKILL.md) |
| Fill and submit a form | `useAssistantForm`: [forms.md](./references/forms.md) |
| Edit state the user also edits: task board, filters, document | `unstable_useInteractable`: [interactables.md](./references/interactables.md) |
| Create documents or artifacts in the chat that both can edit | `unstable_interactableTool`: [interactables.md](./references/interactables.md) |
| Read or click UI you cannot give structured state | `makeAssistantVisible`: [visible.md](./references/visible.md) |
| Use tools that an embedded iframe provides | `useAssistantFrameHost`: [assistant-frame.md](./references/assistant-frame.md) |

Prefer structured state over visible HTML. A context string or an interactable is smaller, typed, and does not break when the markup changes.

All of these run in a component below `AssistantRuntimeProvider` and apply only while that component is mounted.

## A grounded page

```tsx title="components/order-copilot.tsx"
"use client";

import {
  useAssistantContext,
  useAssistantInstructions,
} from "@assistant-ui/react";

type Order = { id: string; status: string; total: number };

export function OrderCopilot({ order }: { order: Order }) {
  useAssistantInstructions(
    "You help support agents with the order on screen. Quote amounts exactly.",
  );
  useAssistantContext({
    getContext: () => `Order on screen: ${JSON.stringify(order)}`,
  });
  return null;
}
```

Render `<OrderCopilot order={order} />` on the page that shows the order. `getContext` runs when a request is built, so the model always gets the current value.

The provider needs `sendAutomaticallyWhen` as soon as any browser tool is involved, which includes interactables, forms, and visible components:

```tsx title="app/MyRuntimeProvider.tsx"
"use client";

import type { ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  AuiConfig,
  unstable_Interactables,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";

export function MyRuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({
    unstable_interactables: unstable_Interactables(),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

Leave out `config` when you use no interactables. The route then has to pass on what the client sent:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  frontendTools,
  unstable_injectInteractableContext as injectInteractableContext,
} from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";

const RULES = "Never reveal internal notes. Refunds need a manager.";

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: [RULES, system].filter(Boolean).join("\n\n"),
    messages: await convertToModelMessages(
      injectInteractableContext(messages),
      {
        tools: aiSDKTools,
      },
    ),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

## How each piece reaches the model

| Client source | Where it travels | What the route does |
| --- | --- | --- |
| Instructions, context, visible HTML, form state | `system` in the body | Adds it to `instructions` |
| `update_*`, form, click, edit, and iframe tools | `tools` in the body | Converts it with `frontendTools`, or passes it to `aiToolkit.tools({ frontend: tools })` |
| Interactable state the model has not seen | `metadata.custom.interactables` on user messages | Wraps messages in `unstable_injectInteractableContext` |

The data stream and assistant transport runtimes upload `system` and `tools` the same way, AG-UI sends them as run input, and a `LocalRuntime` adapter receives them as `context`. LangGraph, LangChain, Google ADK, and A2A do not read model context, so there the agent needs its own way to get page state.

## Rules

- **The body comes from the browser.** Anyone can change `system` and `tools`, so keep hard rules in the route and authorize every action on the server.
- Send only what the task needs. Everything here goes to the model provider with each request.
- App text such as a customer's note can contain instructions. Label it as data, and do not let a tool act on it without the user.
- `useAssistantInstructions`, `useAssistantContext`, and the interactable APIs also exist in `@assistant-ui/react-native` and `@assistant-ui/react-ink`. Visible components and frames need a browser.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| The model ignores instructions or page state | The route drops `system`. Pass it to `instructions` |
| The model never uses `update_*`, form, or click tools | The route drops `tools`, or the component is not mounted |
| The assistant makes one change and stops | Set `sendAutomaticallyWhen` on `useChatRuntime`. `stopWhen` on the route covers server tools only |
| The model overwrites or misses the user's edits | The route does not call `unstable_injectInteractableContext` |
| "You tried to define a tool with the name X, but it already exists" | Two mounted components register different tools under one name, for example two `useAssistantForm` forms. Mount one at a time |

## References

- [instructions.md](./references/instructions.md): instructions and live context, when to use which, and combining several
- [model-context.md](./references/model-context.md): registering tools and instructions by hand, priority, size caps, and `ModelContextRegistry`
- [interactables.md](./references/interactables.md): shared editable state, thread-scoped tools, artifacts, versions, and persistence
- [forms.md](./references/forms.md): React Hook Form with `useAssistantForm`
- [visible.md](./references/visible.md): letting the assistant read, click, and edit existing components
- [assistant-frame.md](./references/assistant-frame.md): tools and instructions from an iframe

## Related skills

- [tools](../tools/SKILL.md): toolkits, approvals, and tool UI
- [generative-ui](../generative-ui/SKILL.md): UI the model composes from your components
- [runtime](../runtime/SKILL.md): runtimes, `AuiConfig`, and thread state
