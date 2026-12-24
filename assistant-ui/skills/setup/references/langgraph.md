# LangGraph with useLangGraphRuntime

`@assistant-ui/react-langgraph` connects a LangGraph graph through a `stream` function that you control, usually over `@langchain/langgraph-sdk`.

Use [`useStreamRuntime`](./langchain.md) for a new app. Use this package when the app needs one of these: your own `stream` function, sending messages while a run is in progress, graph state edits that go out with the next message, a controlled `threadId`, or an existing `useLangGraphRuntime` setup. The server side (graph, `langgraph.json`, proxy route) is the same for both and is on the [LangChain page](./langchain.md#minimal-wiring).

## Contents

- [Install and wiring](#install-and-wiring)
- [Your own stream function](#your-own-stream-function)
- [LangGraph threads as the list](#langgraph-threads-as-the-list)
- [Approvals and interrupts](#approvals-and-interrupts)
- [Agent state](#agent-state)
- [Tools and generated UI](#tools-and-generated-ui)
- [Queue, cancel, attachments](#queue-cancel-attachments)
- [Gotchas](#gotchas)

## Install and wiring

```bash
npm install @assistant-ui/react @assistant-ui/react-langgraph @langchain/langgraph-sdk
```

```ts title="lib/langgraph-client.ts"
import { Client } from "@langchain/langgraph-sdk";

const apiUrl =
  process.env.NEXT_PUBLIC_LANGGRAPH_API_URL ??
  (typeof window === "undefined"
    ? undefined
    : new URL("/api/langgraph", window.location.origin).href);

export const client: Client = new Client(apiUrl ? { apiUrl } : {});
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import {
  unstable_createLangGraphStream,
  useLangGraphRuntime,
  type LangChainMessage,
  type UIMessage,
} from "@assistant-ui/react-langgraph";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { client } from "@/lib/langgraph-client";

type GraphState = { messages: LangChainMessage[]; ui?: UIMessage[] };

const stream = unstable_createLangGraphStream({
  client,
  assistantId: "agent",
  streamMode: ["messages", "updates", "custom", "values"],
});

export function Assistant() {
  const runtime = useLangGraphRuntime({
    stream,
    unstable_allowCancellation: true,
    create: async () => {
      const { thread_id } = await client.threads.create();
      return { externalId: thread_id };
    },
    load: async (externalId) => {
      const { values, tasks } =
        await client.threads.getState<GraphState>(externalId);
      return {
        messages: values.messages ?? [],
        uiMessages: values.ui ?? [],
        interrupts: tasks.flatMap((task) => task.interrupts ?? []),
      };
    },
    getCheckpointId: async (externalId, parentMessages) => {
      const history = await client.threads.getHistory<GraphState>(externalId, {
        limit: 100,
      });
      const match = history.find(({ values }) => {
        const messages = values.messages ?? [];
        return (
          messages.length === parentMessages.length &&
          messages.every((message, i) => message.id === parentMessages[i]?.id)
        );
      });
      return match?.checkpoint.checkpoint_id ?? null;
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

| Option | Without it |
| --- | --- |
| `create` | The first send fails with `Thread has not been initialized.` |
| `load` | An opened thread shows no messages |
| `interrupts` in the result of `load` | A paused thread shows no prompt after a reload |
| `getCheckpointId` | There are no Edit and Regenerate buttons |
| `unstable_allowCancellation` | There is no Stop button |
| `"values"` in `streamMode` | `useLangGraphState` stays empty; the default is `["messages", "updates", "custom"]` |

Keep `"updates"`, because interrupts arrive in it. `unstable_` names can change in any release.

## Your own stream function

`stream(messages, config)` returns an async generator of `{ event, data }`. `messages` holds only what is new: the user message, tool results, or nothing when a command resumes the graph. Pass every field of `config` on, or the feature behind it stops working:

| Field | Use |
| --- | --- |
| `initialize()` | Creates the thread if needed and returns `{ remoteId, externalId }` |
| `abortSignal` | Stop, edit, regenerate, and unmounting or deleting the thread. Switching to another thread does not abort. |
| `command` | `{ resume }`, the answer to an interrupt or approval |
| `checkpointId` | Where to fork for an edit or a regenerate |
| `state` | Edits staged with `useLangGraphSetState`; merge them into the input |
| `runConfig` | The `runConfig` of the message |

This version reads newline-delimited JSON from an endpoint of your own:

```ts title="lib/agent-stream.ts"
import type {
  LangChainMessage,
  LangGraphMessagesEvent,
  LangGraphStreamCallback,
} from "@assistant-ui/react-langgraph";

export const stream: LangGraphStreamCallback<LangChainMessage> =
  async function* (messages, { initialize, abortSignal, ...config }) {
    const { externalId } = await initialize();
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId: externalId, messages, ...config }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body)
      throw new Error(`Agent request failed: ${response.status}`);

    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines)
        if (line.trim())
          yield JSON.parse(line) as LangGraphMessagesEvent<LangChainMessage>;
    }
  };
```

The endpoint writes one JSON object per line, each ended by a newline, with the events of a LangGraph run: `messages/partial` with an array of messages so far, or `messages` with `[chunk, metadata]`; `updates`, where `__interrupt__` holds pending interrupts; `values` with the whole state; `custom`; and `error`. Every message needs a stable `id`, because chunks are merged by it.

## LangGraph threads as the list

By default the list of threads lives in memory. This adapter reads it from LangGraph and works with both packages (`npm install assistant-stream`):

```ts title="lib/langgraph-threads.ts"
import type { RemoteThreadListAdapter } from "@assistant-ui/react";
import type { Client, Thread as GraphThread } from "@langchain/langgraph-sdk";
import { createAssistantStream } from "assistant-stream";

const toThread = ({ thread_id, metadata }: GraphThread) => ({
  status: metadata?.archived ? ("archived" as const) : ("regular" as const),
  remoteId: thread_id,
  externalId: thread_id,
  title: typeof metadata?.title === "string" ? metadata.title : undefined,
});

export const createThreadListAdapter = (
  client: Client,
): RemoteThreadListAdapter => {
  const save = async (threadId: string, metadata: Record<string, unknown>) => {
    await client.threads.update(threadId, { metadata });
  };
  return {
    async list() {
      const threads = await client.threads.search({
        limit: 50,
        sortBy: "updated_at",
        sortOrder: "desc",
      });
      return { threads: threads.map(toThread) };
    },
    async initialize() {
      const { thread_id } = await client.threads.create();
      return { remoteId: thread_id, externalId: thread_id };
    },
    async fetch(threadId) {
      return toThread(await client.threads.get(threadId));
    },
    rename: (threadId, title) => save(threadId, { title }),
    archive: (threadId) => save(threadId, { archived: true }),
    unarchive: (threadId) => save(threadId, { archived: false }),
    delete: (threadId) => client.threads.delete(threadId),
    async generateTitle(threadId, messages) {
      const part = messages[0]?.content.find((p) => p.type === "text");
      const title = part?.type === "text" ? part.text.slice(0, 60) : "New chat";
      await save(threadId, { title });
      return createAssistantStream((controller) => {
        controller.appendText(title);
      });
    },
  };
};
```

Pass it as `unstable_threadListAdapter`, created once, for example `useState(() => createThreadListAdapter(client))`. `cloud`, `create` and `delete` are then ignored, while `load` still runs. The [proxy](./langchain.md#production-proxy) limits the list to the signed-in user. Never forward `threads/search` with your API key and no filter: it returns the threads of every user.

To follow the URL, pass `threadId` and `onThreadIdChange` together. `threadId` needs an adapter that can `fetch` that thread; the in-memory list cannot open an id it has not created. To render the list, use the [thread-list](../../thread-list/SKILL.md) skill. With Assistant Cloud, pass `cloud` and keep `create` and `load`; `delete` then receives the cloud thread id, and `cloud.threads.get(id)` gives the LangGraph id as `external_id`.

## Approvals and interrupts

A review from LangChain's `HumanInTheLoopMiddleware` shows up as Allow and Deny on the gated tool call, with no client code. The conditions are the same as on the [LangChain page](./langchain.md#approvals-and-interrupts). The answer goes out as `config.command`, so a `stream` function of your own has to forward it.

Answer any other interrupt with the hooks:

```tsx title="components/interrupt-prompt.tsx"
"use client";

import {
  useLangGraphInterruptState,
  useLangGraphSendCommand,
} from "@assistant-ui/react-langgraph";

export function InterruptPrompt() {
  const interrupt = useLangGraphInterruptState();
  const sendCommand = useLangGraphSendCommand();
  // The graph calls interrupt({ kind: "confirm", question: "..." }).
  if (interrupt?.value?.kind !== "confirm") return null;
  return (
    <div>
      <p>{interrupt.value.question}</p>
      <button onClick={() => sendCommand({ resume: { approved: true } })}>
        Approve
      </button>
      <button onClick={() => sendCommand({ resume: { approved: false } })}>
        Reject
      </button>
    </div>
  );
}
```

`useLangGraphInterruptState` returns only the first pending interrupt. A graph that raises several at once is better served by `useLangChainRespondAll` in the other package.

## Agent state

```tsx title="components/region-picker.tsx"
"use client";

import {
  useLangGraphSetState,
  useLangGraphState,
} from "@assistant-ui/react-langgraph";

type Filters = { filters: { region: string } };

export function RegionPicker() {
  const region = useLangGraphState<Filters>()?.filters?.region ?? "us";
  const setState = useLangGraphSetState<Filters>();
  return (
    <select
      value={region}
      onChange={(e) => setState({ filters: { region: e.target.value } })}
    >
      <option value="us">US</option>
      <option value="eu">EU</option>
    </select>
  );
}
```

The edit shows at once and is sent as input with the next message; a run in progress does not see it. Return only the keys you change. Everything you return goes through the graph's reducers, so spreading the previous state sends list keys a second time.

## Tools and generated UI

The runtime never sends tool definitions to the graph. Give a tool that the graph runs a renderer with `type: "backend"` and `render` ([tool UI](../../tools/references/tool-ui.md)). For a tool the browser runs or a person answers, bind the tool in the graph and end the run when the model calls it. The result returns as a `tool` message with `JSON.stringify(result)` as its content and starts the next run. When one turn calls several such tools, the runtime waits for all results first.

A UI message from `push_ui_message` renders through a data renderer. Register it with `makeAssistantDataUI`, or on the hook, where `fallback` catches every other name:

```tsx
import { useLangGraphRuntime } from "@assistant-ui/react-langgraph";

export const useGraphRuntime = () =>
  useLangGraphRuntime({
    stream,
    uiComponents: {
      renderers: {
        chart: ({ data }) => <Chart series={data.series} title={data.title} />,
      },
      fallback: ({ name }) => <p>Unknown component: {name}</p>,
    },
  });
```

A UI message is matched to a message by `metadata.message_id` (Python) or `metadata.id` (JavaScript) and does not render without one; in Python pass `message=` to `push_ui_message`, or read the raw list with `useLangGraphUIMessages()`. `uiStateKey` names the state key if it is not `ui`.

For per-event work such as progress from a subgraph, use `eventHandlers` (`onUpdates`, `onSubgraphUpdates`, `onCustomEvent`, `onError` and others) together with `streamSubgraphs: true` in `unstable_createLangGraphStream`. `onMessageChunk` and `useLangGraphMessageMetadata` need `"messages-tuple"` in `streamMode` in place of `"messages"`.

## Queue, cancel, attachments

- `unstable_enableMessageQueue: true` keeps the composer open during a run. A message sent then runs next, before messages queued with `aui.composer.send({ steer: false })`. Render pending ones with `ComposerPrimitive.Queue`.
- Stop aborts the request. The stream helper sets `onDisconnect: "cancel"`, so the server run ends as well. A `client.runs.stream` call of your own needs `signal` and `onDisconnect: "cancel"`, or the thread stays busy and the next message is refused.
- For the same reason, closing the tab ends the run. An app whose runs must survive a reload uses [`useStreamRuntime`](./langchain.md).
- Pass `adapters: { attachments }`. Images go out as `image_url` blocks and other files as `file` blocks with `mime_type`.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Edit forks from the wrong place or repeats the turn | `getCheckpointId` returned `null`, so nothing was forked | Compare by message `id`, and raise the history `limit` for long threads |
| The browser tool runs although the graph paused | The interrupt never reached the runtime | Stream `updates`, and return `interrupts` from `load` |
| A paused thread runs again when the user just types | A new message starts a new run and cancels the open tool calls | Keep the prompt in view and answer it first; `autoCancelPendingToolCalls: false` leaves the tool calls open |
| A frontend tool result starts no run | The call id is not in any `ai` message of the thread | Keep `tool_calls` and their ids in the messages you stream and load |

Docs: https://www.assistant-ui.com/docs/runtimes/langgraph/overview
