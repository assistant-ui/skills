# Custom backend

For a backend that none of the adapters covers: your own HTTP API, an SDK you call directly, messages that already live in a store, or a server whose wire format you can choose.

## Choose

Answer in this order and stop at the first yes.

1. **Can the backend return an AI SDK UI message stream?** Then use `useChatRuntime` and point it at the URL; see [ai-sdk.md](./ai-sdk.md). Tools, approvals and attachments come with it.
2. **Do the messages already live somewhere else** (Redux, Zustand, TanStack Query, a server event log)? Use `useExternalStoreRuntime`. You own the messages and handle each action.
3. **Does the agent have state to show beyond messages, or commands of its own?** Use `useAssistantTransportRuntime`. The server streams state snapshots and receives commands; see [assistant-transport](../../streaming/references/assistant-transport.md).
4. **Is it a Python or other server where you control the response?** Emit the data stream protocol and use `useDataStreamRuntime`; see [data-stream](../../streaming/references/data-stream.md), and [agent-sdks.md](./agent-sdks.md) for a complete Python server.
5. **Otherwise** use `useLocalRuntime`. You write one function that calls your API; the runtime keeps the messages and provides editing, regeneration, branching and stop.

All five drive the same components, so changing later touches only the provider.

## LocalRuntime: call your API per turn

`run` receives the conversation and yields the reply. This adapter reads a response of newline-delimited JSON events. Adapt `toRequest` and the event handling to your format:

```ts title="app/backend-adapter.ts"
import type {
  ChatModelAdapter,
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react";

type BackendEvent =
  | { type: "reasoning"; delta: string }
  | { type: "text"; delta: string }
  | { type: "tool"; id: string; name: string; args: Record<string, string> }
  | { type: "tool-result"; id: string; result: unknown };

const toRequest = (messages: readonly ThreadMessage[]) =>
  messages.map((message) => ({
    role: message.role,
    text: message.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n"),
  }));

async function* readLines(body: NonNullable<Response["body"]>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += value ?? "";
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines)
      if (line.trim()) yield JSON.parse(line) as BackendEvent;
    if (done) return;
  }
}

export const backendAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal, context, unstable_threadId }) {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId: unstable_threadId,
        instructions: context.system,
        messages: toRequest(messages),
      }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body)
      throw new Error(`The agent answered ${response.status}`);

    let reasoning = "";
    let text = "";
    const tools = new Map<string, ToolCallMessagePart>();

    for await (const event of readLines(response.body)) {
      if (event.type === "reasoning") reasoning += event.delta;
      if (event.type === "text") text += event.delta;
      if (event.type === "tool")
        tools.set(event.id, {
          type: "tool-call",
          toolCallId: event.id,
          toolName: event.name,
          args: event.args,
          argsText: JSON.stringify(event.args),
        });
      const tool =
        event.type === "tool-result" ? tools.get(event.id) : undefined;
      if (tool && event.type === "tool-result")
        tools.set(event.id, { ...tool, result: event.result });

      yield {
        content: [
          ...(reasoning
            ? [{ type: "reasoning" as const, text: reasoning }]
            : []),
          ...tools.values(),
          ...(text ? [{ type: "text" as const, text }] : []),
        ],
      };
    }
  },
};
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { backendAdapter } from "./backend-adapter";

export function Assistant() {
  const runtime = useLocalRuntime(backendAdapter);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

Rules that are easy to miss:

- Each `yield` replaces the whole reply so far. Yield the accumulated content, never only the new piece, and keep tool calls outside the loop so they do not vanish on the next chunk.
- Leave out empty text and reasoning parts. Only the last part shows as streaming, so an empty text part placed after the reasoning ends the reasoning display early.
- Pass `abortSignal` on, or Stop only hides the reply. Throw on failure: the message shows the error and can be retried. An abort marks the message as cancelled.
- `run` executes in the browser. Keep model keys behind your API.
- `unstable_threadId` is a temporary id until a thread list adapter gives the thread a stored one.
- `context.tools` holds the tools registered in the page. Convert them with `toToolsJSONSchema(context.tools ?? {})` from `assistant-stream` to send their schemas. The runtime renders tool calls but never runs a tool, not even a toolkit entry with an `execute`. It calls `run` again only after a reply that ended with `requires-action` and reason `tool-calls` has all its results. `toRequest` above sends text only, so map the tool parts too if your backend needs earlier calls and results.

Tools that wait for the user, approval gates, history, resuming a run and the message queue are in [local-runtime](../../runtime/references/local-runtime.md).

## ExternalStoreRuntime: you own the messages

The runtime renders the messages you pass and calls you for every action. A feature appears once its handler exists: `onEdit` gives the edit button, `onReload` regenerate, `onCancel` stop, `setMessages` branch switching.

```tsx title="app/chat-provider.tsx"
"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { streamReply } from "@/lib/stream-reply";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: string;
};

// Module scope: a stable function lets unchanged messages keep their conversion.
const convertMessage = (message: ChatMessage): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  content: message.text,
  ...(message.error && {
    status: { type: "incomplete", reason: "error", error: message.error },
  }),
});

const toUserMessage = (message: AppendMessage): ChatMessage => ({
  id: crypto.randomUUID(),
  role: "user",
  text: message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n"),
});

export function ChatProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const reply = async (history: readonly ChatMessage[]) => {
    const answer = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: "",
    } as const;
    const update = (patch: Partial<ChatMessage>) =>
      setMessages([...history, { ...answer, ...patch }]);
    const { signal } = (controller.current = new AbortController());
    let text = "";

    update({});
    setIsRunning(true);
    try {
      // Yields the pieces of the answer as they arrive.
      for await (const delta of streamReply(history, signal))
        update({ text: (text += delta) });
    } catch (error) {
      if (!signal.aborted) update({ text, error: String(error) });
    } finally {
      setIsRunning(false);
    }
  };

  const upTo = (id: string | null) =>
    messages.slice(0, messages.findIndex((message) => message.id === id) + 1);

  const runtime = useExternalStoreRuntime({
    messages,
    isRunning,
    convertMessage,
    onNew: (message) => reply([...messages, toUserMessage(message)]),
    onEdit: (message) =>
      reply([...upTo(message.parentId), toUserMessage(message)]),
    onReload: (parentId) => reply(upTo(parentId)),
    onCancel: async () => controller.current?.abort(),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

`parentId` names the message that comes before the edited or regenerated one, and is `null` at the start of the thread. Give every message a stable `id`; without one, messages remount when the list changes. The runtime does not store anything, so persistence is whatever your store does.

For tool results, approvals, several threads, and stores that hold a whole state tree, see [external-store](../../runtime/references/external-store.md).
