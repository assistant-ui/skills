# Custom backend

Read this when the server does not speak the AI SDK UI message stream, when your server owns the threads, or when a thread is too long to load at once.

## Contents

- [Pick the runtime](#pick-the-runtime)
- [Streaming fetch](#streaming-fetch)
- [Your own protocol](#your-own-protocol)
- [Server-owned threads](#server-owned-threads)
- [Page a long history](#page-a-long-history)

## Pick the runtime

| Backend | Runtime |
| --- | --- |
| AI SDK route | `useChatRuntime`; nothing here is needed except [threads](#server-owned-threads) |
| LangGraph, LangChain, AG-UI, A2A, Google ADK, Eve, a data stream route | The same adapter package as on the web (`@assistant-ui/react-langgraph` and so on). These depend on the shared core, not on `@assistant-ui/react`. See [setup](../../setup/SKILL.md). |
| Any other protocol | `useLocalRuntime` with a `ChatModelAdapter`, below |
| Your app already keeps messages in a store | `useExternalStoreRuntime`; see [external-store](../../runtime/references/external-store.md) |

Outside an Expo API route of the same project, every URL has to be absolute, and `localhost` means the device itself on Android and on hardware. The endpoint table in the main [SKILL](../SKILL.md#the-chat-endpoint) lists what to use.

## Streaming fetch

React Native's own `fetch` returns no readable `response.body`. Expo SDK 56 and later installs a streaming `fetch` globally. On an older SDK, or with `EXPO_PUBLIC_USE_RN_FETCH=1`, use the one from `expo/fetch`:

```ts title="hooks/transport.ts"
import { AssistantChatTransport } from "@assistant-ui/ai-sdk";
import { fetch as expoFetch } from "expo/fetch";

export const transport = new AssistantChatTransport({
  api: "https://api.example.com/chat",
  fetch: expoFetch as unknown as typeof globalThis.fetch,
});
```

`expo/fetch` does not resolve a relative URL, so give it an absolute one. Without a streaming fetch, `useChatRuntime` fails with `The response body is empty.`

## Your own protocol

`run` receives the messages and yields the whole assistant content so far, not deltas. This one reads a plain text stream:

```ts title="adapters/chat-model.ts"
import type { ChatModelAdapter } from "@assistant-ui/react-native";

export const chatModel: ChatModelAdapter = {
  async *run({ messages, abortSignal, context }) {
    const response = await fetch("https://api.example.com/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system: context.system,
        messages: messages.map(({ role, content }) => ({ role, content })),
      }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Chat request failed (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      yield { content: [{ type: "text", text }] };
    }
  },
};
```

```ts title="hooks/use-app-runtime.ts"
import { useLocalRuntime } from "@assistant-ui/react-native";
import { chatModel } from "@/adapters/chat-model";

export function useAppRuntime() {
  return useLocalRuntime(chatModel);
}
```

Pass `abortSignal` on, or the stop button leaves the request running. Throwing marks the message as failed, which the kit shows as an error. Yield `tool-call` parts to use tools; [local-runtime](../../runtime/references/local-runtime.md) covers them, `maxSteps` and approvals.

## Server-owned threads

A `RemoteThreadListAdapter` owns the list. It does not store messages: a history adapter returned from `unstable_useAdapters` does that for each thread. The `unstable_` prefix means this hook can change in any release.

```tsx title="adapters/threads.ts"
import {
  ExportedMessageRepository,
  useAui,
  type RemoteThreadListAdapter,
  type ThreadHistoryAdapter,
  type ThreadMessageLike,
} from "@assistant-ui/react-native";
import { createAssistantStream } from "assistant-stream";
import { useMemo } from "react";

type StoredThread = { id: string; title?: string; archived: boolean };
type StoredMessage = {
  parentId: string | null;
  message: Omit<ThreadMessageLike, "createdAt"> & { createdAt: string };
};

async function api<T>(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`https://api.example.com${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const toThread = (thread: StoredThread) => ({
  remoteId: thread.id,
  title: thread.title,
  status: thread.archived ? ("archived" as const) : ("regular" as const),
});

function useThreadAdapters() {
  const aui = useAui();
  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      async load() {
        const { remoteId } = aui.threadListItem.getState();
        if (!remoteId) return { messages: [] };
        const rows = await api<StoredMessage[]>(
          `/threads/${encodeURIComponent(remoteId)}/messages`,
        );
        return ExportedMessageRepository.fromBranchableArray(
          rows.map(({ parentId, message }) => ({
            parentId,
            message: { ...message, createdAt: new Date(message.createdAt) },
          })),
        );
      },
      async append({ parentId, message }) {
        const { remoteId } = await aui.threadListItem.initialize();
        await api(`/threads/${encodeURIComponent(remoteId)}/messages`, "POST", {
          parentId,
          message,
        });
      },
    }),
    [aui],
  );
  return useMemo(() => ({ history }), [history]);
}

export const threads: RemoteThreadListAdapter = {
  unstable_useAdapters: useThreadAdapters,
  async list() {
    const rows = await api<StoredThread[]>("/threads");
    return { threads: rows.map(toThread) };
  },
  async initialize(localId) {
    const { id } = await api<{ id: string }>("/threads", "POST", { localId });
    return { remoteId: id, externalId: undefined };
  },
  async fetch(id) {
    return toThread(
      await api<StoredThread>(`/threads/${encodeURIComponent(id)}`),
    );
  },
  rename: (id, title) =>
    api(`/threads/${encodeURIComponent(id)}`, "PATCH", { title }),
  archive: (id) =>
    api(`/threads/${encodeURIComponent(id)}`, "PATCH", { archived: true }),
  unarchive: (id) =>
    api(`/threads/${encodeURIComponent(id)}`, "PATCH", { archived: false }),
  delete: (id) => api(`/threads/${encodeURIComponent(id)}`, "DELETE"),
  async generateTitle(id, messages) {
    return createAssistantStream(async (controller) => {
      const { title } = await api<{ title: string }>(
        `/threads/${encodeURIComponent(id)}/title`,
        "POST",
        { messages },
      );
      controller.appendText(title);
    });
  },
};
```

```ts title="hooks/use-threads-runtime.ts"
import {
  useLocalRuntime,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react-native";
import { chatModel } from "@/adapters/chat-model";
import { threads } from "@/adapters/threads";

export function useThreadsRuntime() {
  return useRemoteThreadListRuntime({
    adapter: threads,
    runtimeHook: function useThreadRuntime() {
      return useLocalRuntime(chatModel);
    },
  });
}
```

- Install `assistant-stream` as a direct dependency: `createAssistantStream` comes from it.
- `fromBranchableArray` needs every message to keep its stored `id`, and parents before their children.
- The server has to save the generated title before the title stream ends.
- With `useChatRuntime` as the inner hook, the history adapter must implement `withFormat`, because messages are stored in the AI SDK format. The same adapter without it throws `ThreadHistoryAdapter is missing the required withFormat method`. [Remote adapter](../../thread-list/references/remote-adapter.md) has that variant.
- Keep the adapter at module scope. A new object reloads the list.
- Threads kept only on the device need none of this: see [adapters](./adapters.md#keep-chats-on-the-device).

## Page a long history

Load the latest page, and let the list ask for the page above it. The external store runtime owns the window:

```tsx title="hooks/use-paged-runtime.ts"
import {
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react-native";
import { useState } from "react";

type Stored = { id: string; role: "user" | "assistant"; text: string };
type Page = { messages: Stored[]; hasMore: boolean };

const convertMessage = (message: Stored): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  content: [{ type: "text", text: message.text }],
});

export function usePagedRuntime(
  latest: Page,
  loadBefore: (messageId: string) => Promise<Page>,
  onNew: (message: AppendMessage) => Promise<void>,
) {
  const [messages, setMessages] = useState(latest.messages);
  const [hasEarlier, setHasEarlier] = useState(latest.hasMore);

  return useExternalStoreRuntime({
    messages,
    convertMessage,
    onNew,
    hasEarlier,
    onLoadEarlier: async () => {
      const first = messages[0];
      if (!first) return;
      const page = await loadBefore(first.id);
      setMessages((current) => [...page.messages, ...current]);
      setHasEarlier(page.hasMore);
    },
  });
}
```

`Thread`, `MessagesFlatList` and `RowsFlatList` read this from the runtime, load when the reader is within one screen of the top, show `s.thread.isLoadingEarlier`, and keep the visible message in place. Keep message ids stable and reuse the message objects already loaded.

A failed page is logged and not retried by itself: catch inside `onLoadEarlier` to show a retry button. When paging state lives in the app instead of the runtime, pass `history={{ hasMore, isLoadingMore, loadMore }}` to `Thread` or the list. The first window belongs to one thread, so key the component that calls this hook by thread id.
