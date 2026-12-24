# LocalRuntime

`useLocalRuntime(adapter, options)` keeps the conversation in the browser and calls your adapter once per reply. Editing, regeneration, branches and cancellation work without further code.

## Contents

- [The adapter](#the-adapter)
- [What the runtime expects](#what-the-runtime-expects)
- [Tools](#tools)
- [Save the conversation](#save-the-conversation)
- [Options](#options)
- [Reconnect to a running reply](#reconnect-to-a-running-reply)
- [Troubleshooting](#troubleshooting)

## The adapter

This adapter streams text and tool calls from a backend that sends one JSON object per line, supports the stop button, and continues a reply after the user answers a tool. Change `AgentEvent` and `applyEvent` to match what your backend sends.

```ts title="lib/agent-adapter.ts"
import type {
  ChatModelAdapter,
  ThreadAssistantMessagePart,
  ToolCallMessagePart,
} from "@assistant-ui/react";
import { toGenericMessages } from "assistant-stream";

// What the backend streams, one JSON object per line.
type AgentEvent =
  | { type: "text"; delta: string }
  | {
      type: "tool-call";
      id: string;
      name: string;
      args: ToolCallMessagePart["args"];
      needsApproval?: boolean;
    }
  | { type: "tool-result"; id: string; result: unknown; isError?: boolean };

async function* readEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (buffer + (value ?? "")).split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines)
      if (line.trim()) yield JSON.parse(line) as AgentEvent;
    if (done) return;
  }
}

const applyEvent = (
  parts: readonly ThreadAssistantMessagePart[],
  earlier: readonly ThreadAssistantMessagePart[],
  event: AgentEvent,
): ThreadAssistantMessagePart[] => {
  if (event.type === "text") {
    const last = parts.at(-1);
    return last?.type === "text"
      ? [...parts.slice(0, -1), { ...last, text: last.text + event.delta }]
      : [...parts, { type: "text", text: event.delta }];
  }
  if (event.type === "tool-call")
    return [
      ...parts,
      {
        type: "tool-call",
        toolCallId: event.id,
        toolName: event.name,
        args: event.args,
        argsText: JSON.stringify(event.args),
        ...(event.needsApproval && { approval: { id: event.id } }),
      },
    ];

  const isCall = (part: ThreadAssistantMessagePart) =>
    part.type === "tool-call" && part.toolCallId === event.id;
  const call = [...parts, ...earlier].find(isCall);
  if (call?.type !== "tool-call") return [...parts];
  const settled = { ...call, result: event.result, isError: event.isError };
  return parts.some(isCall)
    ? parts.map((part) => (isCall(part) ? settled : part))
    : [...parts, settled];
};

export const agentAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal, context, unstable_getMessage }) {
    // Empty on the first call; holds the earlier parts and the user's answers
    // when the runtime calls again after a pause.
    const reply = unstable_getMessage();
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system: context.system,
        messages: toGenericMessages([...messages, reply]),
      }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body)
      throw new Error(`The agent returned ${response.status}`);

    const earlier = reply.role === "assistant" ? reply.content : [];
    let parts: ThreadAssistantMessagePart[] = [];
    for await (const event of readEvents(response.body)) {
      parts = applyEvent(parts, earlier, event);
      yield { content: parts };
    }

    // An unanswered call pauses the run until the user answers it.
    if (parts.some((p) => p.type === "tool-call" && p.result === undefined))
      yield { status: { type: "requires-action", reason: "tool-calls" } };
  },
};
```

Install `assistant-stream` for `toGenericMessages`, which turns the conversation into plain `system`, `user`, `assistant` and `tool` messages. For the first question the backend receives:

```json
{
  "messages": [
    { "role": "user", "content": [{ "type": "text", "text": "Where is order 7?" }] }
  ]
}
```

and answers with lines such as:

```text
{"type":"tool-call","id":"call_1","name":"find_order","args":{"id":7}}
{"type":"tool-result","id":"call_1","result":{"status":"shipped"}}
{"type":"text","delta":"It shipped "}
{"type":"text","delta":"this morning."}
```

If the model fails halfway, the backend must fail the response instead of closing it normally, or the reader takes a cut-off answer for a complete one.

If your backend already speaks the AI SDK UI message stream or the assistant-ui data stream, do not write this adapter. `useDataStreamRuntime` from `@assistant-ui/react-data-stream` is a `LocalRuntime` that decodes both, see [data stream](../../streaming/references/data-stream.md).

## What the runtime expects

- **Each yield replaces the content of this call.** Yield everything received so far, not the new chunk.
- **Order the parts as they arrived, and add a part only when it has content.** A text or reasoning part counts as streaming only while it is the last part, so an empty text part reserved at the end makes the reasoning before it look finished.
- **Pass `abortSignal` on.** Stopping aborts it, and the runtime marks the reply `incomplete` with reason `cancelled`, keeping what was received. Do not catch the `AbortError`.
- **Throw on failure.** The reply becomes `incomplete` with reason `error`, the message of your error is shown, and the user can try again.
- **Leave `status` out for a finished reply.** Set it only to pause for a tool.
- `messages` ends with the message being answered. The reply in progress comes from `unstable_getMessage()`.
- `context` holds what the app registered: `context.system`, `context.tools` and `context.config`. `runConfig.custom` holds per-run settings. `unstable_threadId` is the backend id of the thread when a thread list provides one.
- Extra data for the UI goes in `metadata: { custom: { ... } }` of a yield and arrives as `s.message.metadata.custom`.

## Tools

`LocalRuntime` never executes a tool, not even a toolkit entry with an `execute`. It passes the registered tools to the adapter in `context.tools` and renders tool calls with their toolkit `render`. Who produces the result decides what the adapter does:

| The result comes from | The adapter |
| --- | --- |
| Your backend | Yields the call, then the same call with `result`. The reply keeps running. |
| The user, through a tool UI that calls `addResult` | Yields the call without a result and ends with `requires-action`. |
| Your backend, after the user approves | Yields the call with `approval: { id }`, without a result, and ends with `requires-action`. |
| A browser `execute` in a toolkit | Would have to call it itself. Use `useDataStreamRuntime` or the AI SDK runtime instead, which run it for you. |

`{ status: { type: "requires-action", reason: "tool-calls" } }` pauses the reply. Once every open call has a result or a decision, the runtime calls `run` again with the same `messages`, and what you yield is added to the same reply. `unstable_getMessage()` then holds the earlier parts:

- An answered call has its `result`.
- A denied one has `result: { error }` and `isError: true`.
- An approved one has `approval.approved: true` and still no result. The adapter above sends it as the last tool call without an answer. The backend performs the action and reports a `tool-result` with the same id, which fills in the existing call.

The approval comes from the browser. Check on the server that this user may perform the action.

Sending another message instead of answering ends the pause. The open approval is recorded as cancelled, and `toGenericMessages` reports the call as not completed.

To advertise the app's tools to your backend, send `toToolsJSONSchema(context.tools)` from `assistant-stream`. Toolkits and tool UI are covered in [tools](../../tools/SKILL.md).

## Save the conversation

A history adapter loads the messages when the thread opens and stores each one when it is complete. `append` and `update` can share one upsert.

```ts title="lib/history-adapter.ts"
import type {
  ExportedMessageRepositoryItem,
  ThreadHistoryAdapter,
} from "@assistant-ui/react";

const request = async (url: string, method = "GET", body?: unknown) => {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${url}: ${response.status}`);
  return response;
};

export const createHistoryAdapter = (
  conversationId: string,
): ThreadHistoryAdapter => {
  const url = `/api/conversations/${encodeURIComponent(conversationId)}/messages`;
  const save = async (item: ExportedMessageRepositoryItem) => {
    await request(`${url}/${item.message.id}`, "PUT", item);
  };

  return {
    scopeId: conversationId,
    async load() {
      const items: ExportedMessageRepositoryItem[] = await (
        await request(url)
      ).json();
      return {
        messages: items.map((item) => ({
          ...item,
          message: {
            ...item.message,
            createdAt: new Date(item.message.createdAt),
          },
        })),
      };
    },
    append: save,
    update: save,
    async delete(items) {
      for (const { message } of items)
        await request(`${url}/${message.id}`, "DELETE");
    },
  };
};
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { useMemo } from "react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { agentAdapter } from "@/lib/agent-adapter";
import { createHistoryAdapter } from "@/lib/history-adapter";

export function Assistant({ conversationId }: { conversationId: string }) {
  const history = useMemo(
    () => createHistoryAdapter(conversationId),
    [conversationId],
  );
  const runtime = useLocalRuntime(agentAdapter, { adapters: { history } });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

- Store the item as it is, `parentId` included; it is what brings edited and regenerated messages back as branches. Return rows in the order they were written. The branch of the last row opens, unless `load` also returns a `headId`.
- Turn `createdAt` back into a `Date`, as `load` does above.
- `update` lets the runtime store a reply that waits for an approval, so the question survives a reload. Without it, a paused reply is saved only once it ends.
- `delete` turns on message deletion.
- `scopeId` names what this history belongs to. When it changes, the runtime clears the messages and the draft and loads the new one. Recreating the adapter with the same `scopeId` does nothing.
- A failed write is logged and raises the `thread.historyWriteError` event. The message stays on screen, so tell the user it was not saved.

For a list of conversations, do not key this by hand. Use a thread list, which gives every thread its own history: [thread-list](../../thread-list/SKILL.md).

## Options

| Option | Meaning |
| --- | --- |
| `adapters` | `history`, `attachments`, `speech`, `dictation`, `voice`, `feedback`, `suggestion`. See [adapters](./adapters.md). |
| `initialMessages` | Messages the thread opens with, as `ThreadMessageLike[]`. A history that is not empty replaces them. Give them a fixed `createdAt` when the page is prerendered. |
| `cloud` | An `AssistantCloud` instance, for a saved thread list. See [cloud](../../cloud/SKILL.md). |
| `maxSteps` | Default 2. Limits how often one reply may call the adapter, but counts only the entries your adapter reports in `metadata.steps`. An adapter that reports none is not limited. |
| `unstable_enableMessageQueue` | Lets the user send during a run. The message waits in `s.composer.queue` and is sent when the run ends. Stopping the run clears the queue. |
| `unstable_humanToolNames` | Only the listed tools hold a pause; an open call to any other tool does not. Leave it out to have every open call hold it. |

## Reconnect to a running reply

If the backend keeps generating while the page reloads, hand the runtime a generator that reads the job. It yields the same shape as `run`.

```tsx title="components/reconnect.tsx"
import {
  useAui,
  useAuiState,
  type ChatModelRunResult,
} from "@assistant-ui/react";
import { useEffect, useRef } from "react";

export function Reconnect({
  readJob,
}: {
  readJob: () => AsyncGenerator<ChatModelRunResult, void>;
}) {
  const aui = useAui();
  const isLoading = useAuiState((s) => s.thread.isLoading);
  const started = useRef(false);

  useEffect(() => {
    if (isLoading || started.current) return;
    started.current = true;
    const parentId = aui.thread.getState().messages.at(-1)?.id ?? null;
    aui.thread.resumeRun({ parentId, stream: readJob });
  }, [aui, isLoading, readJob]);

  return null;
}
```

Render it only when the backend reports a running job. `stream` is required here. A history adapter can do the same without a component: return `unstable_resume: true` from `load` and implement `resume`.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Text jumps and earlier text disappears | The adapter yields chunks. Yield the accumulated text. |
| Tool calls vanish when the next text arrives | `content` is rebuilt from the latest event. Keep all parts, as above. |
| The adapter is called over and over | It returns `requires-action` although every call has a result. Return it only while a call is open. |
| The reply stops after the tool call and nothing runs | The tool has a browser `execute`, which `LocalRuntime` does not call. |
| Stop does nothing until the reply ends | `abortSignal` is not passed to `fetch` or the SDK call. |
| Dates break after a reload | `load` returns `createdAt` as a string. Convert it to a `Date`. |
