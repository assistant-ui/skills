# Storing threads

How to keep the thread list and its messages in your database, in the browser, or in a store your app already has.

## Contents

- [A complete adapter](#a-complete-adapter)
- [What the server needs](#what-the-server-needs)
- [Adapter methods](#adapter-methods)
- [Messages with LocalRuntime](#messages-with-localruntime)
- [Creating the thread before writing](#creating-the-thread-before-writing)
- [One adapter per user](#one-adapter-per-user)
- [In the browser](#in-the-browser)
- [Threads in your own store](#threads-in-your-own-store)

## A complete adapter

This adapter works with `useChatRuntime`. Pass it to `useRemoteThreadListRuntime` as shown in the [skill](../SKILL.md#main-setup).

```ts title="lib/thread-list-adapter.ts"
import {
  useAui,
  type RemoteThreadListAdapter,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import { createAssistantStream } from "assistant-stream";
import { useMemo } from "react";

type ThreadRow = {
  id: string;
  title: string | null;
  archived: boolean;
  updatedAt: string;
  custom?: Record<string, unknown>;
};

const api = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`/api/threads${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok)
    throw new Error(`${init?.method ?? "GET"} ${path}: ${response.status}`);
  return response.status === 204 ? (undefined as T) : response.json();
};

const patch = (id: string, change: Partial<ThreadRow>) =>
  api<void>(`/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(change),
  });

const toMetadata = (row: ThreadRow) => ({
  remoteId: row.id,
  status: row.archived ? ("archived" as const) : ("regular" as const),
  title: row.title ?? undefined,
  lastMessageAt: new Date(row.updatedAt),
  custom: row.custom,
});

function useThreadAdapters() {
  const aui = useAui();
  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      // useChatRuntime reads and writes only through withFormat.
      load: async () => ({ messages: [] }),
      append: async () => {},
      withFormat: (format) => {
        const save = async (item: Parameters<typeof format.encode>[0]) => {
          const { remoteId } = await aui.threadListItem.initialize();
          await api(`/${encodeURIComponent(remoteId)}/messages`, {
            method: "PUT",
            body: JSON.stringify({
              id: format.getId(item.message),
              parent_id: item.parentId,
              format: format.format,
              content: format.encode(item),
            }),
          });
        };
        return {
          async load() {
            const { remoteId } = aui.threadListItem.getState();
            if (!remoteId) return { messages: [] };
            const rows = await api<Parameters<typeof format.decode>[0][]>(
              `/${encodeURIComponent(remoteId)}/messages`,
            );
            return { messages: rows.map((row) => format.decode(row)) };
          },
          append: save,
          update: save,
        };
      },
    }),
    [aui],
  );
  return useMemo(() => ({ history }), [history]);
}

export const threadListAdapter: RemoteThreadListAdapter = {
  async list({ after } = {}) {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const page = await api<{ threads: ThreadRow[]; nextCursor?: string }>(
      query,
    );
    return {
      threads: page.threads.map(toMetadata),
      nextCursor: page.nextCursor,
    };
  },
  fetch: async (id) =>
    toMetadata(await api<ThreadRow>(`/${encodeURIComponent(id)}`)),
  async initialize(_localId, options) {
    const { id } = await api<{ id: string }>("", {
      method: "POST",
      body: JSON.stringify({ custom: options?.custom }),
    });
    return { remoteId: id };
  },
  rename: (id, title) => patch(id, { title }),
  updateCustom: (id, custom) => patch(id, { custom: custom ?? {} }),
  archive: (id) => patch(id, { archived: true }),
  unarchive: (id) => patch(id, { archived: false }),
  delete: (id) => api(`/${encodeURIComponent(id)}`, { method: "DELETE" }),
  async generateTitle(id, messages) {
    const { title } = await api<{ title: string }>(
      `/${encodeURIComponent(id)}/title`,
      {
        method: "POST",
        body: JSON.stringify({ messages }),
      },
    );
    return createAssistantStream((controller) => {
      controller.appendText(title);
    });
  },
  unstable_useAdapters: useThreadAdapters,
};
```

`unstable_useAdapters` is a hook that runs inside each open thread. It returns that thread's `history`, and `attachments` or `feedback` if they differ per thread. Read `aui.threadListItem` inside each call, as above, not once when the hook runs, because the thread has no `remoteId` yet at that point. Memoize what it returns.

`generateTitle` must store the title before its stream ends. The runtime shows what you stream and does not call `rename`.

## What the server needs

| Route | Does |
| --- | --- |
| `GET /api/threads?after=` | One page of threads, newest first, as `{ threads, nextCursor }` |
| `POST /api/threads` | Creates a thread, stores `custom`, returns `{ id }` |
| `GET`, `PATCH`, `DELETE /api/threads/:id` | Reads, changes or removes one thread with its messages |
| `GET /api/threads/:id/messages` | Rows in the order they were first written |
| `PUT /api/threads/:id/messages` | Inserts or replaces one row |
| `POST /api/threads/:id/title` | Makes a title from the messages, stores it, returns `{ title }` |

- Store the row `{ id, parent_id, format, content }` unchanged. `content` is JSON your server does not need to understand, `parent_id` rebuilds branches, and `format` must come back exactly as it was sent.
- The key is thread and message id together. Replace on conflict, because a message is written again when it changes, for example after an approval.
- Check on every route that the thread belongs to the signed-in user. The ids come from the browser, and one from the page's URL can hold anything, which is why the adapter encodes them.

Working servers: SQLite in the [chat history recipe](https://www.assistant-ui.com/docs/recipes/chat-history), Postgres with sign-in in [custom thread persistence](https://www.assistant-ui.com/docs/integrations/persistence/custom-adapter).

## Adapter methods

| Method | Required | Called |
| --- | --- | --- |
| `list({ after })` | Yes | On mount without `after`, then once per `loadMore()` with the last `nextCursor` |
| `fetch(remoteId)` | Yes | When the app opens a thread that is not in the loaded pages, such as one from a URL |
| `initialize(localId, { custom })` | Yes | Once per thread, on its first message. Returns `{ remoteId, externalId? }`. |
| `rename`, `archive`, `delete` | Yes | From the matching action |
| `generateTitle(remoteId, messages)` | Yes | After the first message, and once more after the first reply if there is still no title. A manual rename stops it. |
| `unarchive` | No | Without it, archived threads open as archived and `s.threads.canUnarchive` is false |
| `updateCustom` | No | From `updateCustom()`. Without it, that call fails on saved threads. |
| `unstable_useAdapters` | No | In each open thread, for its history and other adapters |
| `storeKey` | No | A string that names the backend, see [below](#one-adapter-per-user) |

If you do not want generated titles, return the start of the first message, and store that. `createSimpleTitleAdapter()` from `@assistant-ui/react` computes such a title.

List and thread data share one shape: `{ remoteId, status, title?, lastMessageAt?, externalId?, custom? }` with `status` `"regular"` or `"archived"`. `lastMessageAt` is a `Date`; the installed list groups by it.

## Messages with LocalRuntime

`LocalRuntime` calls `load`, `append` and `update` directly and ignores `withFormat`. Use this hook as `unstable_useAdapters` instead:

```ts title="lib/use-local-thread-adapters.ts"
import {
  useAui,
  type ExportedMessageRepositoryItem,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import { useMemo } from "react";

export function useLocalThreadAdapters() {
  const aui = useAui();
  const history = useMemo<ThreadHistoryAdapter>(() => {
    const save = async (item: ExportedMessageRepositoryItem) => {
      const { remoteId } = await aui.threadListItem.initialize();
      const response = await fetch(
        `/api/threads/${encodeURIComponent(remoteId)}/messages`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
        },
      );
      if (!response.ok) throw new Error("The message was not saved");
    };
    return {
      async load() {
        const { remoteId } = aui.threadListItem.getState();
        if (!remoteId) return { messages: [] };
        const response = await fetch(
          `/api/threads/${encodeURIComponent(remoteId)}/messages`,
        );
        if (!response.ok) throw new Error("The messages could not be loaded");
        const items: ExportedMessageRepositoryItem[] = await response.json();
        return {
          messages: items.map(({ message, ...item }) => ({
            ...item,
            message: { ...message, createdAt: new Date(message.createdAt) },
          })),
        };
      },
      append: save,
      update: save,
    };
  }, [aui]);
  return useMemo(() => ({ history }), [history]);
}
```

The stored row is then the item itself, `{ parentId, message }`, keyed by `message.id`. Runtimes whose backend keeps the transcript, such as LangGraph, load it from there and need no history adapter.

## Creating the thread before writing

The user's message appears at once, while `initialize` may still be running. Every write that needs the backend id waits for it:

```ts
const { remoteId } = await aui.threadListItem.initialize();
```

It is safe to call as often as you like and always resolves to the same ids for one thread. The same applies in the `onNew` of an external store and in a request that sends the thread id to your chat route.

## One adapter per user

When the adapter depends on the signed-in user or workspace, build it in `useMemo` and give it a `storeKey` made of everything that selects the data, for example `` `${userId}:${workspaceId}` ``. A new key resets the list. Recreating the adapter with the same key keeps the list and the changes still in flight. A constant key would carry one user's pending changes over to the next.

## In the browser

For a prototype, `createLocalStorageAdapter` keeps threads and messages in a key-value store. It comes from `@assistant-ui/core/react`, so install `@assistant-ui/core` next to `@assistant-ui/react`.

```ts title="lib/browser-threads.ts"
import {
  createLocalStorageAdapter,
  createSimpleTitleAdapter,
} from "@assistant-ui/core/react";

const inBrowser = typeof window !== "undefined";

export const browserThreads = createLocalStorageAdapter({
  storage: {
    getItem: async (key) => (inBrowser ? localStorage.getItem(key) : null),
    setItem: async (key, value) => {
      if (inBrowser) localStorage.setItem(key, value);
    },
    removeItem: async (key) => {
      if (inBrowser) localStorage.removeItem(key);
    },
  },
  titleGenerator: createSimpleTitleAdapter(),
});
```

Two tabs that write at the same time can lose a thread, so move to a database before real use.

## Threads in your own store

With `useExternalStoreRuntime` you keep the threads next to the messages. The adapter is plain data plus callbacks, rebuilt when the store changes.

```tsx title="app/chat-runtime-provider.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ExternalStoreThreadListAdapter,
} from "@assistant-ui/react";
import { useMemo, type ReactNode } from "react";
import {
  convertMessage,
  createConversation,
  openConversation,
  removeConversation,
  sendMessage,
  updateConversation,
  useConversations,
} from "@/lib/conversations";

export function ChatRuntimeProvider({ children }: { children: ReactNode }) {
  const conversations = useConversations((s) => s.conversations);
  const currentId = useConversations((s) => s.currentId);
  const current = conversations.find((c) => c.id === currentId);

  const threadList = useMemo<ExternalStoreThreadListAdapter>(
    () => ({
      threadId: currentId,
      threads: conversations
        .filter((c) => !c.archived)
        .map((c) => ({ status: "regular", id: c.id, title: c.title })),
      archivedThreads: conversations
        .filter((c) => c.archived)
        .map((c) => ({ status: "archived", id: c.id, title: c.title })),
      onSwitchToNewThread: () => createConversation(),
      onSwitchToThread: (id) => openConversation(id),
      onRename: (id, title) => updateConversation(id, { title }),
      onArchive: (id) => updateConversation(id, { archived: true }),
      onUnarchive: (id) => updateConversation(id, { archived: false }),
      onDelete: (id) => removeConversation(id),
    }),
    [conversations, currentId],
  );

  const runtime = useExternalStoreRuntime({
    messages: current?.messages ?? [],
    isRunning: current?.isRunning ?? false,
    convertMessage,
    onNew: (message) => sendMessage(currentId, message),
    adapters: { threadList },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

- Take `threadId` and `messages` from the same store, in the same render.
- `onSwitchToNewThread` has to create a conversation and select it. There is no unsent draft here: every thread is regular or archived, and `id` is also what `initialize()` returns.
- After archiving or deleting the open conversation, select another one yourself.
- An action without its callback fails with an error in the console, so hide the matching control.
- `isRunning` belongs to the conversation, not to the page. A reply that continues in the background must write to the conversation it started in, which is why `sendMessage` gets the id.
- Only the open thread exists in the runtime. The rows of other threads always report `isRunning: false`.
