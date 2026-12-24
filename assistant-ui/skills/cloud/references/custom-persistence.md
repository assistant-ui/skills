# Custom persistence

For apps that need more than `useChatRuntime({ cloud })`: a runtime without a `cloud` option, your own ids on Cloud threads, a backend that owns the transcript, a server that owns the run, or messages in your own format. To store threads in your own database instead of Cloud, use [thread-list](../../thread-list/references/remote-adapter.md).

- [Put the Cloud list around a runtime](#put-the-cloud-list-around-a-runtime)
- [Options the wrapper does not have](#options-the-wrapper-does-not-have)
- [A backend that owns the transcript](#a-backend-that-owns-the-transcript)
- [Runs your server holds](#runs-your-server-holds)
- [Store messages without a runtime](#store-messages-without-a-runtime)

## Put the Cloud list around a runtime

`useCloudThreadListRuntime` runs one hook per open thread and gives it Cloud history, attachments and feedback. AG-UI and A2A get Cloud this way:

```tsx title="app/runtime-provider.tsx"
"use client";

import { useState, type ReactNode } from "react";
import { HttpAgent } from "@ag-ui/client";
import {
  AssistantCloud,
  AssistantRuntimeProvider,
  useCloudThreadListRuntime,
} from "@assistant-ui/react";
import { useAgUiRuntime } from "@assistant-ui/react-ag-ui";

const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
});

function useAgentThread() {
  const [agent] = useState(() => new HttpAgent({ url: "/api/agent" }));
  return useAgUiRuntime({ agent });
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useCloudThreadListRuntime({
    cloud,
    runtimeHook: useAgentThread,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

The same wrapper adds your own ids to an AI SDK chat. `useChatRuntime` detects the surrounding list and uses it instead of creating one, so leave its `cloud` option out:

```tsx title="lib/use-order-chat-runtime.ts"
import {
  useCloudThreadListRuntime,
  type AssistantCloud,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { createConversation, deleteConversation } from "@/lib/conversations";

function useChatThread() {
  return useChatRuntime();
}

export function useOrderChatRuntime(cloud: AssistantCloud) {
  return useCloudThreadListRuntime({
    cloud,
    runtimeHook: useChatThread,
    create: async () => ({ externalId: await createConversation() }),
    delete: async (cloudThreadId) => {
      const { external_id } = await cloud.threads.get(cloudThreadId);
      if (external_id) await deleteConversation(external_id);
    },
  });
}
```

- `create` runs when the user sends the first message, before the Cloud thread exists. Its `externalId` becomes `external_id` and, in the UI, `s.threadListItem.externalId`.
- `delete` runs before the Cloud thread is deleted and receives the **Cloud** thread id. Look up your own id as above.
- An adapter that the inner runtime passes itself, such as `adapters.attachments`, wins over the Cloud one.

## Options the wrapper does not have

Build the list from its two parts to set `upsert`, `staleAfter`, `sdk` or `onThreadIdChange`:

```tsx title="lib/use-cloud-list-runtime.ts"
import {
  useCloudThreadListAdapter,
  useRemoteThreadListRuntime,
  type AssistantCloud,
  type AssistantRuntime,
} from "@assistant-ui/react";

export function useCloudListRuntime(
  cloud: AssistantCloud,
  runtimeHook: () => AssistantRuntime,
  onThreadIdChange: (threadId: string | undefined) => void,
) {
  const adapter = useCloudThreadListAdapter({
    cloud,
    create: async (threadId) => ({ externalId: threadId }),
    upsert: true,
    staleAfter: 120_000,
  });
  return useRemoteThreadListRuntime({
    adapter,
    runtimeHook,
    allowNesting: true,
    onThreadIdChange,
  });
}
```

| Option | Effect |
| --- | --- |
| `upsert` | A creation retried after a lost answer reuses the thread with the same `externalId`. Needs `create`, and an id that names one conversation. |
| `staleAfter` | Milliseconds a run in another tab may be silent before it reads as interrupted. |
| `scopeId` | Account or workspace identity. See [authorization](./authorization.md#changing-user-or-workspace). |

Plain TypeScript code can build the same adapter with `createCloudThreadListAdapter` from `@assistant-ui/core/react`.

## A backend that owns the transcript

LangGraph, LangChain, Google ADK, OpenCode, Pi and Eve keep messages on their own backend. Passing `cloud` adds the thread list, titles, feedback and engagement events. After each run, Cloud also stores a copy of the messages for the dashboard. The app never reads that copy: `load` still comes from your backend.

```tsx title="app/runtime-provider.tsx"
"use client";

import type { ReactNode } from "react";
import { AssistantCloud, AssistantRuntimeProvider } from "@assistant-ui/react";
import { useLangGraphRuntime } from "@assistant-ui/react-langgraph";
import {
  createThread,
  deleteThread,
  getThreadState,
  sendMessage,
} from "@/lib/chat-api";

const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
});

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useLangGraphRuntime({
    cloud,
    // Pass the whole config on. An approval arrives as `command`, with no messages.
    stream: async (messages, { initialize, ...config }) => {
      const { externalId } = await initialize();
      if (!externalId) throw new Error("Thread not found");
      return sendMessage({ threadId: externalId, messages, ...config });
    },
    create: async () => ({ externalId: (await createThread()).thread_id }),
    load: async (externalId) => {
      const state = await getThreadState(externalId);
      return {
        messages: state.values.messages ?? [],
        interrupts: state.tasks.flatMap((task) => task.interrupts ?? []),
      };
    },
    delete: async (cloudThreadId) => {
      const { external_id } = await cloud.threads.get(cloudThreadId);
      if (external_id) await deleteThread(external_id);
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

- `load` receives your backend's id and `delete` receives the Cloud id.
- `unstable_threadListAdapter` (LangGraph, LangChain) or `sessionAdapter` (ADK) takes over the list. `cloud`, `create` and `delete` then do nothing.
- Only messages with an id from the backend are copied. `telemetry: { messages: false }` on the client keeps the copy out of Cloud.
- These runtimes send no run reports, so export [server traces](./telemetry.md#server-traces) with the Cloud thread id as `gen_ai.conversation.id`.

## Runs your server holds

By default a run ends when its tab closes. A server that keeps the run going has to hold the run lease and store the reply itself. The Python package `assistant-stream` does this for Pydantic AI over AG-UI:

```python title="main.py"
import os

from pydantic_ai import Agent
from starlette.applications import Starlette
from assistant_stream.pydantic_ai import (
    AssistantCloudRuns,
    CloudUser,
    DurableAGUI,
    SqliteThreadStore,
)

from auth import verify_session

agent = Agent("openai:gpt-6-luna", instructions="You are a helpful assistant.")


async def owner(request):
    user = await verify_session(request.headers.get("authorization"))
    return user.id if user else None


async def cloud_user(request):
    user = await verify_session(request.headers.get("authorization"))
    return CloudUser(user_id=user.id, workspace_id=user.id) if user else None


durable = DurableAGUI(
    agent,
    threads=SqliteThreadStore("threads.db"),
    owner=owner,
    cloud=AssistantCloudRuns(api_key=os.environ["ASSISTANT_API_KEY"], user=cloud_user),
)
app = Starlette(routes=durable.routes())
```

`user_id` and `workspace_id` must be the ones the browser's token names, or the server cannot find the thread. The server then stores the reply, ends the lease and reports the run.

In the browser, set `unstable_serverRuns` on `useCloudThreadListRuntime`, and give `create` the thread's id as `externalId` so both sides agree on it. The tab then stores only the user's messages, rejoins a run in progress when a thread opens, and the list marks running threads (`s.threadListItem.isRunning`). `unstable_serverRuns` can change in any release.

The browser side also needs an agent that can reconnect. Copy `lib/durable-agent.ts` and `lib/cloud-durable.ts` from the [example](https://github.com/assistant-ui/assistant-ui/tree/main/examples/with-pydantic-ai-durable), and follow [Durable threads](https://www.assistant-ui.com/docs/runtimes/ag-ui/durable-threads).

## Store messages without a runtime

`CloudMessagePersistence` maps your message ids to Cloud ids and waits for a parent to be stored before its child. `createFormattedPersistence` adds your message shape. For AI SDK messages the format already exists:

```ts title="lib/message-store.ts"
import {
  CloudMessagePersistence,
  createFormattedPersistence,
  type AssistantCloud,
} from "assistant-cloud";
import { aiSDKV6FormatAdapter } from "assistant-cloud/ai-sdk";

export const createMessageStore = (cloud: AssistantCloud) =>
  createFormattedPersistence(
    new CloudMessagePersistence(cloud),
    aiSDKV6FormatAdapter,
  );
```

`store.append(threadId, { parentId, message })` writes one message, and `store.load(threadId)` returns `{ messages: [{ parentId, message }] }` with parents first. Threads stored this way open in `useChatRuntime`. For another shape, pass a `MessageFormatAdapter`:

| Member | Contract |
| --- | --- |
| `format` | Name stored with each message. Rows with another name are ignored on load. |
| `encode({ parentId, message })` | JSON to store |
| `decode({ id, parent_id, format, content })` | `{ parentId, message }`. Use the row's `id` as the message id. |
| `getId(message)` | A stable id, 1 to 255 characters |

Cloud reads `content.role` to count active users and to write titles, so keep a `role` of `"user"` or `"assistant"` in a custom shape. Titles are extracted only from `aui/v0` and `ai-sdk/*` messages.

- Use one store per open thread, and call `reset()` on the persistence object when you reuse it for another thread.
- `store.isPersisted(id)` tells whether a message is stored already. `append` writes even when it is, so check first.
- `useChatRuntime` with your own `adapters.history` needs `withFormat` on that adapter and throws without it.
