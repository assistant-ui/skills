# Resumable streams

`assistant-stream/resumable` keeps an answer running when the browser reloads or loses its connection. The first request becomes the producer: its bytes go to a store, and the response is read back from that store. A later request replays every stored byte from the beginning and then follows the producer to the end. It works on encoded bytes, so any format can be resumed.

Contents: [Server](#server) | [Client](#client) | [Stop](#stop) | [Several threads](#several-threads) | [Who may resume](#who-may-resume) | [Stores](#stores) | [Deployment](#deployment) | [Context methods and errors](#context-methods-and-errors) | [Other runtimes](#other-runtimes) | [Your own store](#your-own-store) | [Gotchas](#gotchas)

To start from generated files, `npx assistant-ui@latest add ai-sdk-backend-resumable` adds both routes with an in-memory store, and `npx assistant-ui@latest create my-app --example with-resumable-stream` creates a full app.

## Server

One context per process, kept on `globalThis` so that both routes and a hot reload share it:

```ts title="lib/resumable-context.ts"
import {
  createInMemoryResumableStreamStore,
  createResumableStreamContext,
  type ResumableStreamContext,
  type ResumableStreamStore,
} from "assistant-stream/resumable";
import { after } from "next/server";

async function createStore(): Promise<ResumableStreamStore> {
  const url = process.env["REDIS_URL"];
  if (!url) return createInMemoryResumableStreamStore();

  const { createClient } = await import("redis");
  const { createRedisResumableStreamStore } =
    await import("assistant-stream/resumable/redis");
  const client = createClient({ url });
  client.on("error", (error) => console.error("redis", error));
  await client.connect();
  return createRedisResumableStreamStore(client);
}

const slot = globalThis as typeof globalThis & {
  resumableContext?: Promise<ResumableStreamContext> | undefined;
};

export function getResumableContext(): Promise<ResumableStreamContext> {
  slot.resumableContext ??= createStore().then(
    (store) =>
      createResumableStreamContext({
        store,
        waitUntil: (promise) => after(promise),
      }),
    (error: unknown) => {
      slot.resumableContext = undefined;
      throw error;
    },
  );
  return slot.resumableContext;
}
```

The chat route gives each answer a new id and returns it in a header:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  UI_MESSAGE_STREAM_HEADERS,
} from "ai";
import { RESUMABLE_STREAM_ID_HEADER } from "assistant-stream/resumable";
import { getResumableContext } from "@/lib/resumable-context";
import { activeRuns } from "@/lib/active-runs";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = { ...frontendTools(tools ?? {}) };
  const modelMessages = await convertToModelMessages(messages, {
    tools: aiSDKTools,
  });

  const streamId = crypto.randomUUID();
  const abort = new AbortController();
  activeRuns.set(streamId, abort);

  const context = await getResumableContext();
  const body = await context.run(streamId, () => {
    const result = streamText({
      model: openai("gpt-6-luna"),
      instructions: system,
      messages: modelMessages,
      tools: aiSDKTools,
      stopWhen: isStepCount(10),
      abortSignal: abort.signal,
    });
    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: messages,
        generateMessageId: () => crypto.randomUUID(),
        onEnd: () => {
          activeRuns.delete(streamId);
        },
      }),
    }).body!;
  });

  return new Response(body, {
    headers: {
      ...UI_MESSAGE_STREAM_HEADERS,
      [RESUMABLE_STREAM_ID_HEADER]: streamId,
    },
  });
}
```

```ts title="app/api/chat/resume/[streamId]/route.ts"
import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { RESUMABLE_STREAM_ID_HEADER } from "assistant-stream/resumable";
import { getResumableContext } from "@/lib/resumable-context";

export const maxDuration = 300;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ streamId: string }> },
) {
  const { streamId } = await params;
  const context = await getResumableContext();
  const body = await context.resume(streamId);
  if (!body) return new Response("Stream not found", { status: 404 });

  return new Response(body, {
    headers: {
      ...UI_MESSAGE_STREAM_HEADERS,
      [RESUMABLE_STREAM_ID_HEADER]: streamId,
    },
  });
}
```

- Do not pass `req.signal` to the model. It fires when the browser goes away, which is the moment the run has to survive.
- Pass `originalMessages` together with `generateMessageId`. The id becomes part of the stored bytes, so a replay updates the same message instead of adding a second one. With `originalMessages`, a follow-up after a frontend tool keeps the id of the message it continues.
- Start the model call inside the callback of `run`. It is not called when the stream id already exists. The callback must return a stream, not a promise, so do the asynchronous work before.

## Client

`useChatRuntime` reconnects by itself when its transport has `resumable`:

```ts title="lib/resumable-storage.ts"
import { createResumableSessionStorage } from "@assistant-ui/ai-sdk";

export const resumableStorage = createResumableSessionStorage();
```

```tsx title="app/page.tsx"
"use client";

import { useMemo } from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { resumableStorage } from "@/lib/resumable-storage";

export default function Page() {
  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: "/api/chat",
        resumable: {
          storage: resumableStorage,
          resumeApi: (streamId) => `/api/chat/resume/${streamId}`,
        },
      }),
    [],
  );
  const runtime = useChatRuntime({
    transport,
    onResumeError: (error) => console.error("Could not resume", error),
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

The transport stores the id from the response header in `sessionStorage`, and removes it when the stream contains the AI SDK `finish` event. When a stored id is found on load, the runtime waits for the history and then calls the resume route once. A 204 or 404 from that route removes the id, and so does any other failure unless `canResume` is set.

The reconnect restores the answer, not the conversation. The user's messages come back only if the app also has a [history adapter](../../runtime/references/adapters.md) or a thread list that stores them.

`canResume: true` adds a manual Resume control (`ComposerPrimitive.Resume`) after Stop or a failed reconnect. It is safe only when the server replays the whole message with the same message id, as the routes above do. An id is then kept through errors, so clear it with `storage.clear(threadId)` when your endpoint reports a final failure with another status.

## Stop

Stop in the composer closes the browser's connection. The run goes on, the stored id stays, and a reload picks the answer up again. If Stop should end the run, tell the server and forget the id:

```ts title="lib/active-runs.ts"
const slot = globalThis as typeof globalThis & {
  activeRuns?: Map<string, AbortController>;
};

export const activeRuns = (slot.activeRuns ??= new Map());
```

```ts title="app/api/chat/stop/[streamId]/route.ts"
import { activeRuns } from "@/lib/active-runs";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ streamId: string }> },
) {
  const { streamId } = await params;
  activeRuns.get(streamId)?.abort();
  activeRuns.delete(streamId);
  return new Response(null, { status: 204 });
}
```

```tsx title="components/stop-run.tsx"
"use client";

import { AuiIf, useAui } from "@assistant-ui/react";
import { resumableStorage } from "@/lib/resumable-storage";

export function StopRun() {
  const aui = useAui();

  const stop = () => {
    const streamId = resumableStorage.getStreamId();
    aui.thread.cancelRun();
    if (!streamId) return;
    resumableStorage.clear();
    void fetch(`/api/chat/stop/${streamId}`, { method: "POST" });
  };

  return (
    <AuiIf condition={(s) => s.thread.isRunning}>
      <button type="button" onClick={stop}>
        Stop
      </button>
    </AuiIf>
  );
}
```

An aborted AI SDK stream ends with an `abort` event and no `finish`, so the transport does not remove the id for you.

The map works while one process serves the app. With several, send the abort through something they share, such as Redis pub/sub. `context.delete(streamId)` is not a substitute: it ends all readers and removes the bytes, but the AI SDK keeps calling the model.

## Several threads

One storage key is right for one chat. With a thread list, the last thread to write wins, and an answer can resume in the wrong conversation. Create the transport and the storage inside the per-thread runtime hook, with a key taken from the thread:

```tsx title="app/runtime-provider.tsx"
"use client";

import { useMemo, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  useAui,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react";
import {
  AssistantChatTransport,
  createResumableSessionStorage,
  useChatRuntime,
} from "@assistant-ui/ai-sdk";
import { threadListAdapter } from "@/lib/thread-list-adapter";

function useThreadRuntime() {
  const aui = useAui();
  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: "/api/chat",
        resumable: {
          storage: createResumableSessionStorage({
            key: () => {
              const item = aui.threadListItem.getState();
              return `resumable-stream:${item.remoteId ?? item.id}`;
            },
          }),
          resumeApi: (streamId) => `/api/chat/resume/${streamId}`,
        },
      }),
    [aui],
  );
  return useChatRuntime({ transport });
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useRemoteThreadListRuntime({
    adapter: threadListAdapter,
    runtimeHook: useThreadRuntime,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

Prefer `remoteId` in the key, because a local id is different after a reload. For Assistant Cloud, get the adapter from `useCloudThreadListAdapter({ cloud })`.

## Who may resume

The routes above serve anyone who knows the id, and the id shows up in response headers, `sessionStorage` and logs. Before you call `run`, save the id together with the user id, for example in Redis under a key of your own with the same TTL. In the resume and stop routes, compare it with the signed-in user, and answer 404 for a stream of someone else.

## Stores

| Store | Import | Use for |
| --- | --- | --- |
| `createInMemoryResumableStreamStore(options?)` | `assistant-stream/resumable` | Development, or one long-lived process. Lost on restart. |
| `createRedisResumableStreamStore(client, options?)` | `assistant-stream/resumable/redis` | Production with `redis` (node-redis 5). Pass a connected client. |
| `createIoredisResumableStreamStore(client, options?)` | `assistant-stream/resumable/ioredis` | Production with `ioredis` 5 or 6, single node or cluster |

Redis options: `keyPrefix` (`"aui:resumable"`), `defaultTtlMs` (24 hours), `pollIntervalMs` (100), `maxChunkBytes`, `readBatchSize`. In-memory options: `defaultTtlMs`, `maxChunkBytes`, `maxEntriesPerStream`, `maxStreams`, `gcIntervalMs`.

- Stream ids match `/^[A-Za-z0-9_.:-]{1,256}$/`. A UUID is fine.
- The keys of a stream are `<prefix>:{<streamId>}:meta` and `<prefix>:{<streamId>}:data:<generation>`. The braces keep them on one cluster slot.
- The TTL restarts with every write, so it has to cover the longest silent gap, such as a slow tool call, not the whole run. `ttlMs` on the context overrides the default of the store.
- Every reader polls Redis every `pollIntervalMs`, the first response included.
- The Redis stores use `EVALSHA` and `EVAL`. A service without scripting needs your own store.

Leases: when a producer acquires a stream, the store gives it a token, and each append and the final write are applied only while that token still owns the stream. If a stream expires and another request takes the same id, the old producer is refused with the code `missing` and cannot mix its bytes into the new answer. The built-in stores do this by themselves.

## Deployment

- **Serverless.** The platform stops background work when the response ends. `waitUntil` keeps the producer alive: `after` on Next.js, and `ctx.waitUntil` on Cloudflare Workers, where you create the context per request. The function's time limit still applies to the whole run, so raise `maxDuration`.
- **More than one instance.** The in-memory store cannot work, because the resume request may reach another instance. Use Redis.
- **Restarts.** The run lives in the process that started it. When that process dies the producer dies too, and readers wait until the TTL ends the stream. Keep the TTL short enough that this is acceptable.
- **Sensitive content.** The bytes stay in the store until the TTL ends, also after the answer is complete. Shorten the TTL, or call `context.delete(streamId)` when you have saved the message.
- **Observability.** `createResumableStreamContext` takes `onAcquire(streamId, role)`, `onAppend(streamId, bytes)`, `onFinalize(streamId, status, error?)` and `onError(streamId, error)`. Errors in them are logged and do not affect the stream.

## Context methods and errors

| Method | Result |
| --- | --- |
| `run(streamId, makeStream)` | A stream of the stored bytes. Calls `makeStream` only for the first caller of an id. |
| `resume(streamId)` | The same stream, or `null` when the id is unknown or expired |
| `requireResume(streamId)` | Throws `ResumableStreamError` with the code `missing` instead of returning `null` |
| `status(streamId)` | `"streaming"`, `"done"`, `"error"` or `"missing"` |
| `delete(streamId)` | Removes the stream and ends its readers |

`ResumableStreamError.code` is `missing`, `exists`, `finalized` or `invalid-id`. `run` and `resume` throw `invalid-id` for a malformed id, so return 404 for that in a route that takes the id from the URL.

If the producer's stream fails, the status becomes `error`, and readers get the stored bytes followed by a stream error.

## Other runtimes

The `resumable` option of `AssistantChatTransport` reads only the UI message stream of the AI SDK. For streams written with the `assistant-stream` controller, two helpers do the server part, including the id header:

```ts title="lib/agent-stream.ts"
import { AssistantTransportEncoder } from "assistant-stream";
import {
  createResumableAssistantStreamResponse,
  createResumeAssistantStreamResponse,
} from "assistant-stream/resumable";
import { getResumableContext } from "@/lib/resumable-context";

const encoder = () => new AssistantTransportEncoder();

export async function startRun(streamId: string) {
  return createResumableAssistantStreamResponse({
    context: await getResumableContext(),
    streamId,
    encoder,
    callback: async (controller) => {
      controller.appendText("Hello");
    },
  });
}

export async function resumeRun(streamId: string) {
  return createResumeAssistantStreamResponse({
    context: await getResumableContext(),
    streamId,
    encoder,
  });
}
```

Both use the data stream format unless you pass an `encoder`, and both need the same one. The second returns 404 when the stream is gone.

| Runtime | How it resumes |
| --- | --- |
| `useChatRuntime` | As above |
| `useAssistantTransportRuntime` | `resumeApi`, see [assistant-transport](./assistant-transport.md#resume-after-a-reload) |
| AG-UI with Pydantic AI | `DurableAGUI`, see [python](./python.md#durable-ag-ui-threads) |
| `useDataStreamRuntime` | No built-in resume. Use one of the others when you need it. |

## Your own store

Implement `ResumableStreamStore` for another database: `acquire`, `append`, `finalize`, `read`, `status` and `delete`, plus the optional `acquireLease`. The parts that go wrong:

- `acquire` must check and insert in one atomic step, for example `INSERT ... ON CONFLICT DO NOTHING`. A read followed by a write lets two producers mix their bytes.
- `read(streamId, cursor, signal)` yields entries after the cursor, waits for new ones, and ends when the stream is finalized. An empty cursor means from the beginning. It must return without an error when `signal` aborts.
- `finalize` returns `false` when the stream was already finished or the lease is not valid.
- Copy the bytes on append and on read.

The full contract with an example is in the [custom store guide](https://www.assistant-ui.com/docs/guides/resumable-stream-stores).

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| After a reload the answer stays cut off where it was | The model call was aborted with the request, or the platform stopped the producer | Do not pass `req.signal`, and set `waitUntil` |
| The resume route answers 404 in development | A hot reload or a restart created a new in-memory store | Keep the context on `globalThis`, or use Redis |
| The answer appears twice after a reload | The replay has another message id | Pass `generateMessageId` and `originalMessages` |
| A finished or stopped answer resumes again | No `finish` event was seen, so the id was kept | Clear the storage on Stop. For another format, pass `isFinishEvent` in `resumable`. |
| Another conversation continues in the open thread | All threads share one storage key | Use a key per thread |
