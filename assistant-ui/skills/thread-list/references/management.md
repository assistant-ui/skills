# Managing threads

State and actions of the list, and the cases a real sidebar runs into.

## Contents

- [State](#state)
- [Actions](#actions)
- [Failures](#failures)
- [Titles](#titles)
- [Pins and other custom fields](#pins-and-other-custom-fields)
- [Open thread in the URL](#open-thread-in-the-url)
- [Reload](#reload)
- [More pages](#more-pages)
- [Replies in the background](#replies-in-the-background)

## State

| Field | Meaning |
| --- | --- |
| `s.threads.mainThreadId` | `id` of the open thread |
| `s.threads.newThreadId` | `id` of the unsent draft, or `null` when there is none. The draft is open when it equals `mainThreadId`. |
| `s.threads.threadIds`, `archivedThreadIds` | Rows, in the order the backend returned them, with threads started in this session first |
| `s.threads.threadItems` | Data of every known thread, including the draft and the archived ones |
| `s.threads.isLoading`, `loadError` | The first page |
| `s.threads.hasMore`, `isLoadingMore` | Further pages |
| `s.threads.switchError` | The last thread that could not be opened, `{ threadId, error }` |
| `s.threadListItem` | One thread: `id`, `remoteId`, `externalId`, `title`, `status`, `lastMessageAt`, `isRunning`, `custom` |

`status` is `"new"`, `"regular"` or `"archived"`. `threadItems` is an array; look items up by `id`.

## Actions

| Call | Effect |
| --- | --- |
| `aui.threads.switchToNewThread()` | Opens the draft. It becomes a stored thread with its first message. |
| `aui.threads.switchToThread(id)` | Opens a thread by `id` or `remoteId`. One that is not in the list is fetched. |
| `aui.threads.item({ id })` | A handle with the item actions below |
| `aui.threadListItem.rename(title)`, `archive()`, `unarchive()`, `delete()` | Change the row at once and call the backend |
| `aui.threadListItem.switchTo()` | Opens this row |
| `aui.threadListItem.initialize()` | Creates the thread in the backend if needed and resolves to `{ remoteId, externalId }` |
| `aui.threadListItem.unmount()` | Drops the messages of a visited thread from memory and stops its run; the row stays |

- Archiving or deleting the open thread opens a new one.
- Opening an archived thread unarchives it. To only look at it, call `switchTo({ unarchive: false })`.
- Actions are typed as `void`. Render from state instead of waiting for them. Code that has to wait uses the runtime object, whose `runtime.threads.switchToThread(id)` and `runtime.threads.getItemById(id).rename(title)` return promises.

React to a switch with the event, which gives you both ids. It does not fire for the thread that is open on mount.

```tsx title="components/selection-log.tsx"
import { useAuiEvent } from "@assistant-ui/react";

export function SelectionLog() {
  useAuiEvent("threads.selectionChanged", ({ threadId, previousThreadId }) => {
    console.log("from", previousThreadId, "to", threadId);
  });
  return null;
}
```

## Failures

A failed rename, archive or delete is undone in the list and logged to the console. A thread that cannot be opened leaves the current one selected and sets `switchError`:

```tsx title="components/thread-errors.tsx"
import { useAui, useAuiState } from "@assistant-ui/react";

export function ThreadErrors() {
  const aui = useAui();
  const failedId = useAuiState((s) => s.threads.switchError?.threadId);
  const listFailed = useAuiState((s) => s.threads.loadError !== undefined);

  if (listFailed)
    return (
      <p role="alert">
        Conversations could not be loaded.{" "}
        <button onClick={() => void aui.threads.reload()}>Try again</button>
      </p>
    );
  if (failedId)
    return (
      <p role="alert">
        This conversation could not be opened.{" "}
        <button onClick={() => aui.threads.switchToThread(failedId)}>
          Try again
        </button>
      </p>
    );
  return null;
}
```

A failed list load is also retried when the browser comes back online or the tab becomes visible.

## Titles

The runtime asks the adapter's `generateTitle` for a title after the first message, and again after the first reply if there is none. A rename by the user stops it. Store the title in `generateTitle`; the runtime only displays what it streams. `aui.threadListItem.generateTitle()` asks again, for example from a menu.

Until there is a title, `title` is `undefined`. Give `ThreadListItemPrimitive.Title` a `fallback`.

## Pins and other custom fields

`custom` is an object of your own on each thread. Return it from `list()` and `fetch()`, and implement `updateCustom` to change it from the interface.

```tsx title="components/pin-button.tsx"
import { useAui, useAuiState } from "@assistant-ui/react";

export function PinButton() {
  const aui = useAui();
  const custom = useAuiState((s) => s.threadListItem.custom);
  const pinned = custom?.pinned === true;

  return (
    <button
      aria-pressed={pinned}
      onClick={() =>
        aui.threadListItem.updateCustom({ ...custom, pinned: !pinned })
      }
    >
      {pinned ? "Unpin" : "Pin"}
    </button>
  );
}
```

`updateCustom` replaces the whole object, so spread the current one. On an unsent draft it changes only memory, and `initialize(localId, { custom })` receives the value when the thread is created. An `initialize` that ignores it loses the field.

## Open thread in the URL

`useRemoteThreadListRuntime` and `useChatRuntime({ cloud })` take `threadId` and `onThreadIdChange`. Both deal in `remoteId`, and `undefined` means a new thread.

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { useSearchParams } from "next/navigation";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";
import { threadListAdapter } from "@/lib/thread-list-adapter";

const showInUrl = (threadId: string | undefined) => {
  const url = new URL(window.location.href);
  if (threadId) url.searchParams.set("thread", threadId);
  else url.searchParams.delete("thread");
  window.history.replaceState(null, "", url);
};

export function Assistant() {
  const threadId = useSearchParams().get("thread") ?? undefined;
  const runtime = useRemoteThreadListRuntime({
    adapter: threadListAdapter,
    runtimeHook: () => useChatRuntime(),
    threadId,
    onThreadIdChange: showInUrl,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="grid h-dvh grid-cols-[240px_1fr]">
        <ThreadList />
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

- Pass both options. With `threadId` alone, a click in the sidebar opens a thread while the URL still names the old one.
- `onThreadIdChange` reports a thread the user started once the backend id exists, and is not called for changes that came in through `threadId`.
- Next.js follows `history.replaceState` in `useSearchParams`. It also wants a `Suspense` boundary around a component that calls `useSearchParams`.

## Reload

| Call | Does |
| --- | --- |
| `aui.threads.reload()` | Runs `list()` again. The open thread and its messages stay. |
| `aui.threads.reloadMainThread()` | Loads the open thread's messages again |

Call `reload()` when sign-in finishes after the first render, or when threads changed elsewhere:

```tsx title="components/reload-on-sign-in.tsx"
import { useAui } from "@assistant-ui/react";
import { useEffect } from "react";

export function ReloadOnSignIn({ userId }: { userId: string | undefined }) {
  const aui = useAui();
  useEffect(() => {
    if (userId) void aui.threads.reload();
  }, [aui, userId]);
  return null;
}
```

If the user can change while the page is open, give the adapter a `storeKey` with the user id as well. A new key resets the list and the open thread instead of refreshing them.

`reloadMainThread()` is for changes that no stream delivered, such as an approval raised by another process. When `s.thread.capabilities.refetchThread` is true, the runtime refreshes in place and keeps the draft. Otherwise a stored thread is mounted again, which drops the draft and any running reply. Call it for an event, not on a timer, and skip it while `s.thread.isRunning` is true.

## More pages

Return `nextCursor` from `list()` to offer more. `aui.threads.loadMore()` calls `list({ after: nextCursor })` and appends the result. An empty or missing cursor ends the list, parallel calls share one request, and a failed page is logged and can be requested again. `ThreadListPrimitive.LoadMore` is the button for it, see [custom-ui](./custom-ui.md#load-more-while-scrolling).

## Replies in the background

`useLocalRuntime`, `useRemoteThreadListRuntime` and Cloud keep every visited thread alive. A reply goes on after the user switches away, its row shows `isRunning`, and the finished message is saved to the right thread. An external store keeps only the open thread, so your store has to continue the reply itself.

To hear about a reply that ended in any thread, listen at every scope:

```tsx title="components/reply-toasts.tsx"
import { useAui, useAuiEvent } from "@assistant-ui/react";
import { toast } from "sonner";

export function ReplyToasts() {
  const aui = useAui();
  useAuiEvent({ scope: "*", event: "thread.runEnd" }, ({ threadId }) => {
    if (threadId === aui.threads.getState().mainThreadId) return;
    const { title } = aui.threads.item({ id: threadId }).getState();
    toast(`${title ?? "A chat"} has a new reply`);
  });
  return null;
}
```
