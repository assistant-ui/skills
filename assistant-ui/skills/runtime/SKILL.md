---
name: runtime
description: "Connects an assistant-ui chat to your own backend or store, and reads or changes chat state from code. Use when writing a ChatModelAdapter for useLocalRuntime, wiring useExternalStoreRuntime to Zustand, Redux or TanStack Query, adding attachment, history, feedback, speech, dictation or voice adapters, using useAui, useAuiState, useAuiEvent, AuiConfig or AuiProvider, or fixing 'Maximum update depth exceeded', missing scope errors and ThreadState type errors, and when testing a chat. For AI SDK, LangGraph and other framework backends start with setup; for several conversations use thread-list."
license: MIT
---

# Runtime and chat state

A runtime holds the conversation, runs each turn against a backend, and is the only part of the chat that talks to it. Every component under `AssistantRuntimeProvider` reads that state and calls its actions through one client, whether it is a primitive, an installed element or your own code.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick a runtime

Decide by who owns the messages.

| Situation | Use |
| --- | --- |
| The backend is a framework or protocol: AI SDK, LangGraph, LangChain, Google ADK, A2A, AG-UI, Eve | Its own runtime hook, see [setup](../setup/SKILL.md) |
| The backend takes the conversation and returns a reply, in any format | `useLocalRuntime`, see [local-runtime](./references/local-runtime.md) |
| The messages already live in your store, or the server owns the transcript and you mirror it | `useExternalStoreRuntime`, see [external-store](./references/external-store.md) |
| The backend streams the agent's state rather than messages | `useAssistantTransportRuntime`, see [streaming](../streaming/SKILL.md) |

Do not pick the external store for a plain chat API. `LocalRuntime` gives you editing, regeneration, branches and cancellation; with an external store you write each of them as a handler.

## Smallest chat

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const adapter: ChatModelAdapter = {
  async run({ messages, abortSignal }) {
    const response = await fetch("/api/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: abortSignal,
    });
    if (!response.ok) throw new Error(`Backend error ${response.status}`);
    const { text } = await response.json();
    return { content: [{ type: "text", text }] };
  },
};

export function Assistant() {
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

`Thread` is installed with `npx shadcn@latest add @assistant-ui/thread`. Streaming, tools and persistence are in [local-runtime](./references/local-runtime.md).

## Read, act, react

| Hook | Use it to |
| --- | --- |
| `useAuiState(selector)` | Read a value while rendering. The component re-renders when that value changes. |
| `useAui()` | Call actions and take one-off snapshots in event handlers and effects. It does not subscribe. |
| `useAuiEvent(name, callback)` | Run a side effect at the moment something happens. |

```tsx title="components/chat-header.tsx"
import { useAui, useAuiEvent, useAuiState } from "@assistant-ui/react";

export function ChatHeader() {
  const aui = useAui();
  const title = useAuiState((s) => s.threadListItem.title);
  const canStop = useAuiState((s) => s.composer.canCancel);

  useAuiEvent("thread.runEnd", ({ threadId }) => {
    console.log("reply finished in", threadId);
  });

  return (
    <header>
      <h1>{title ?? "New chat"}</h1>
      {canStop && <button onClick={() => aui.composer.cancel()}>Stop</button>}
      <button onClick={() => aui.thread.append("Summarize this chat")}>
        Summarize
      </button>
    </header>
  );
}
```

The header only has to render under the provider, not inside the thread. Do not copy `isRunning` or messages into a second store.

Rules that prevent most bugs:

1. **Return one stable value per selector.** Select a primitive or a value the store already holds, such as `s.thread.messages`, and call the hook again for the next value. A selector that builds an object or array, including `filter` and `map`, fails with "Maximum update depth exceeded". Derive in `useMemo` instead.
2. **Scopes are properties, their methods are calls.** Write `aui.thread.cancelRun()`, never `aui.thread().cancelRun()`.
3. **Do not call `getState()` while rendering.** It is a snapshot and goes stale.
4. **Read a scope that may be missing through `optional`**: `s.optional.message?.role`, `aui.optional.message?.reload()`. The plain accessor is always truthy, so testing `if (aui.message)` proves nothing.
5. **Inside a message, `composer` is that message's edit composer.** Reach the main input with `aui.thread.composer()`.
6. **Take identity from the list item.** `s.threadListItem.id` is the local id; `s.threadListItem.remoteId` is your backend's id and stays undefined until the thread is saved.

## Add scopes such as tools and suggestions

Pass them through `config` on the runtime provider.

```tsx title="app/providers.tsx"
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Suggestions,
  Tools,
  useLocalRuntime,
} from "@assistant-ui/react";
import type { ReactNode } from "react";
import { agentAdapter } from "@/lib/agent-adapter";
import toolkit from "@/lib/toolkit";

const config = AuiConfig({
  tools: Tools({ toolkit }),
  suggestions: Suggestions(["What can you do?"]),
});

export function Providers({ children }: { children: ReactNode }) {
  const runtime = useLocalRuntime(agentAdapter);
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

An `AuiProvider` placed **outside** `AssistantRuntimeProvider` is ignored without an error, because the runtime provider starts an isolated client that inherits nothing from the tree above it. To give one part of the chat its own scope, nest a provider inside and extend the client you are under:

```tsx title="app/billing/page.tsx"
"use client";

import {
  AuiConfig,
  AuiProvider,
  Suggestions,
  useAui,
} from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const config = AuiConfig({
  suggestions: Suggestions(["Explain my last invoice"]),
});

export default function BillingPage() {
  const aui = useAui();
  return (
    <AuiProvider extends={aui} config={config}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AuiProvider>
  );
}
```

A nested provider without `extends` throws in development. A nested scope replaces the outer one of the same name for everything below it, so register all tools in one `Tools({ toolkit })` at the top: a second one further down hides the renderers of the first.

## Types: store value or runtime snapshot

`ThreadState`, `MessageState`, `ComposerState`, `AttachmentState` and `ThreadListItemState` describe values from `useAuiState` and from `aui.*.getState()`. A value read from the `runtime` object has the matching `ThreadRuntimeState`, `MessageRuntimeState` and so on. Look at the object the value came from, not at the name you expect; [types](./references/types.md) has the table.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| "Maximum update depth exceeded" after adding a selector | The selector returns a new object or array. Split it into one call per value. |
| `The current scope does not have a "message" property.` | The component renders outside a message. Render it inside `ThreadPrimitive.Messages`, or read `s.optional.message`. |
| "You are using a component or hook that requires an AuiProvider" | The component is outside `AssistantRuntimeProvider`. Move the provider up, or publish the client, see [state-hooks](./references/state-hooks.md#another-react-root-or-plain-code). |
| Tools or suggestions never show up | Their `AuiProvider` wraps the runtime provider. Use `config` as above. |
| The same errors although the provider is there | Two copies of `@assistant-ui/store` or `@assistant-ui/core` are installed. Check with `npm ls @assistant-ui/store @assistant-ui/core @assistant-ui/tap` and align the versions. |
| The stop button never appears | The external store adapter has no `onCancel`, so `canCancel` stays false while a reply runs. |
| A toolkit's `execute` never runs | `LocalRuntime` does not execute tools, and an external store does so only when asked. See the tool sections of both references. |

## References

- [runtime-concepts](./references/runtime-concepts.md): the runtime object against the client, provider layout, capabilities, branches, and what cancelled, interrupted and resumable runs look like.
- [state-hooks](./references/state-hooks.md): every scope, selector rules, events, and reading state from another React root.
- [local-runtime](./references/local-runtime.md): a complete adapter with streaming, tools, approvals, cancellation and saved history.
- [external-store](./references/external-store.md): a complete Zustand store with streaming, tools, editing, branches and persistence.
- [adapters](./references/adapters.md): attachments, history, feedback, suggestions, speech and dictation.
- [voice](./references/voice.md): live voice sessions with OpenAI Realtime, Gemini Live or your own provider.
- [types](./references/types.md): which type name to use, and the shapes of messages, parts and statuses.
- [testing](./references/testing.md): component, tool UI, route and browser tests without a model.
- [vue-solid-svelte](./references/vue-solid-svelte.md): the runtime, storage, toolkits and external stores in Vue, Solid and Svelte, where the React hooks do not exist.
- [custom-scopes](./references/custom-scopes.md): your own state next to `thread` and `composer`, with `@assistant-ui/store` and `@assistant-ui/tap`.

## Related skills

- [setup](../setup/SKILL.md): install assistant-ui and connect a framework backend.
- [thread-list](../thread-list/SKILL.md): several conversations, switching and saving them.
- [tools](../tools/SKILL.md): define toolkits, tool UI and approvals.
- [update](../update/SKILL.md): move code written for an earlier version.
