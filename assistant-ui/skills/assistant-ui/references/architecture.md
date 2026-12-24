# How assistant-ui fits together

## The layers

| Layer | Owns | Where it lives |
| --- | --- | --- |
| Elements | Styling and layout | Your project, `components/assistant-ui/elements/` |
| Primitives | Behavior, accessibility, keyboard support; no styles | `@assistant-ui/react` |
| The `aui` client | One way to read state and call actions for every scope | `@assistant-ui/store`, re-exported by `@assistant-ui/react` |
| Runtime | Messages, composer, the current run, branches, threads | `@assistant-ui/core`, plus an adapter package for the backend |
| Backend | The model call, server tools, keys, authorization | Your server or an agent platform |
| Assistant Cloud, optional | Stored threads, files, run reports, scores | A hosted service |

Dependencies point downwards. An element never calls the backend; it calls an action such as `aui.composer.send()`, and the runtime does the rest. That is why the same `Thread` works with every runtime, and why a component that fetches messages itself is the wrong design.

## One turn

1. The user types in the composer. The draft is composer state, not a message yet.
2. `send` turns the draft and its attachments into a user message and starts a run.
3. The runtime collects the **model context**: instructions, app context, and the tools that the client offers. It sends that and the messages to the backend.
4. The backend streams. The runtime converts each chunk into message parts, and `s.thread.isRunning` is true while it does.
5. A frontend tool call runs in the browser, and its result starts the next request. A call that needs the user leaves the message in `requires-action` until someone answers.
6. The run ends. The message status becomes `complete`, or `incomplete` with a reason.

The components never see the wire format, so a backend change stays inside the runtime.

## Two core runtimes

Every runtime is built on one of these, which explains most differences between them.

- **Local** (`useLocalRuntime`): assistant-ui keeps the messages. You write one function that produces a reply. Editing, branching, and regenerating work without more code.
- **External store** (`useExternalStoreRuntime`): you keep the messages. You pass them in and handle each action. A feature exists only if you pass its handler, so a missing Edit button usually means a missing `onEdit`.

The LangGraph, LangChain, ADK, AG-UI, A2A, OpenCode, and AI SDK adapters are external stores that somebody already wrote.

## Scopes

A scope is a named piece of state with actions. The provider or primitive around a component decides which scopes it can reach.

| Scope | Available |
| --- | --- |
| `threads`, `thread`, `composer` | Anywhere under `AssistantRuntimeProvider`; `composer` is the nearest one, the thread's or the edited message's |
| `threadListItem` | In a thread list row, and for the open thread |
| `message` | Inside `ThreadPrimitive.Messages` |
| `part` | Inside `MessagePrimitive.Parts` |
| `attachment` | Inside an attachments iterator |
| `tools`, `suggestions`, `dataRenderers`, `modelContext` and scopes of other packages | Where a provider mounted them with `AuiConfig` |

Reading a scope that is not there throws. A component that may render in either place reads `s.optional.message?.role`, which is `undefined` instead.

```tsx title="app/runtime-provider.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Suggestions,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import type { ReactNode } from "react";
import toolkit from "./toolkit";

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useChatRuntime();
  const config = AuiConfig({
    tools: Tools({ toolkit }),
    suggestions: Suggestions(["What can you do?", "Summarize this page"]),
  });
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

`AssistantRuntimeProvider` starts from an empty client. An `AuiProvider` placed around it contributes nothing, and there is no error. Put scopes in `config`, or nest an `AuiProvider extends={aui}` inside. The [runtime](../../runtime/SKILL.md) skill covers this in depth.

## Messages

A thread is a tree of messages, and what you see is one path through it. Editing a message or regenerating a reply adds a sibling instead of overwriting, which is what a branch picker switches between.

A message has a `role` (`user`, `assistant`, `system`), a list of parts, and `metadata`, whose `custom` object is yours.

| Part | Carries |
| --- | --- |
| `text`, `reasoning` | Text that streams |
| `image`, `file` | Media; audio is a `file` with an `audio/*` MIME type |
| `tool-call` | `toolName`, `args`, `argsText`, and later `result` |
| `source` | A citation |
| `data` | Your own payload, identified by `name` |
| `generative-ui` | A component tree from the backend |

An assistant message also has a `status`:

| `status.type` | Meaning |
| --- | --- |
| `running` | Parts are still arriving |
| `requires-action` | Waiting for a tool result, an approval, or an answer |
| `complete` | Finished |
| `incomplete` | Stopped early; `reason` is `cancelled`, `error`, `length`, `content-filter`, `tool-calls`, or `other` |

Render parts through `MessagePrimitive.Parts` and switch on `part.type`. Do not join the text of a message by hand to display it, because tool calls and reasoning sit between text parts.

## Where a feature belongs

| You want to | Put it in |
| --- | --- |
| Change how something looks | The element source in the project |
| Give the model a capability | A toolkit entry ([tools](../../tools/SKILL.md)) |
| Tell the model about the page | Instructions or context ([copilots](../../copilots/SKILL.md)) |
| Accept files, speak, dictate, collect feedback | An adapter on the runtime ([runtime](../../runtime/SKILL.md)) |
| Save conversations | Cloud, or a history and thread list adapter ([thread-list](../../thread-list/SKILL.md)) |
| Check who may do what | The backend, always |

More: [Architecture](https://www.assistant-ui.com/docs/architecture), [Runtime](https://www.assistant-ui.com/docs/concepts/runtime), [Messages and parts](https://www.assistant-ui.com/docs/concepts/messages).
