---
name: thread-list
description: "Adds several conversations to an assistant-ui chat: a sidebar, new, switch, rename, archive, delete, titles, search, paging, and saving threads in your own database or store. Use when installing or customizing ThreadList, building one from ThreadListPrimitive, writing a RemoteThreadListAdapter for useRemoteThreadListRuntime or an ExternalStoreThreadListAdapter, syncing the open thread with the URL, or when messages load into the wrong thread. For managed storage use cloud; for the runtime of a single conversation use runtime."
license: MIT
---

# Thread list

A thread is one conversation. Without further setup a runtime holds one thread in memory, and a reload starts over. A thread list keeps many, switches between them and saves them where you decide.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Decide where threads are kept

| Storage | Use | You write |
| --- | --- | --- |
| Your own database | `useRemoteThreadListRuntime` with a `RemoteThreadListAdapter` | The adapter and its API routes, see [remote-adapter](./references/remote-adapter.md) |
| Assistant Cloud | `useChatRuntime({ cloud })` or `useLocalRuntime(adapter, { cloud })` | Nothing, see [cloud](../cloud/SKILL.md) |
| Your own store, with `useExternalStoreRuntime` | `adapters: { threadList }` | An `ExternalStoreThreadListAdapter`, see [remote-adapter](./references/remote-adapter.md#threads-in-your-own-store) |
| The browser, for a prototype | `createLocalStorageAdapter` | A storage wrapper, see [remote-adapter](./references/remote-adapter.md#in-the-browser) |
| A framework server that has sessions of its own | The options of that framework's runtime | See [setup](../setup/SKILL.md) |

Choose the storage first. The user interface is the same for all of them.

## Main setup

```bash
npx shadcn@latest add @assistant-ui/thread @assistant-ui/thread-list
```

The command needs the `@assistant-ui` entry in `components.json`, or a Base UI project gets the Radix version; see [elements](../elements/SKILL.md#install).

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";
import { threadListAdapter } from "@/lib/thread-list-adapter";

export function Assistant() {
  const runtime = useRemoteThreadListRuntime({
    adapter: threadListAdapter,
    runtimeHook: () => useChatRuntime(),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex h-dvh">
        <aside className="w-72 overflow-y-auto border-e p-2">
          <ThreadList />
        </aside>
        <main className="min-w-0 flex-1">
          <Thread />
        </main>
      </div>
    </AssistantRuntimeProvider>
  );
}
```

`runtimeHook` runs once for every thread the user opens, inside that thread. Any runtime hook works there, for example `() => useLocalRuntime(adapter)`. The adapter is in [remote-adapter](./references/remote-adapter.md#a-complete-adapter). With Cloud, replace both options by `useChatRuntime({ cloud })`.

`ThreadList` brings search, date groups, rename, archive and delete. For an app that uses the shadcn sidebar, `npx shadcn@latest add @assistant-ui/threadlist-sidebar` installs `ThreadListSidebar`, which already contains `ThreadList` and needs a `SidebarProvider` around it. Its header and footer hold placeholder links, so edit them.

## Act on threads

```tsx title="components/thread-menu.tsx"
import { useAui, useAuiState } from "@assistant-ui/react";

export function ThreadMenu() {
  const aui = useAui();
  const title = useAuiState((s) => s.threadListItem.title);
  const isSaved = useAuiState((s) => s.threadListItem.remoteId !== undefined);

  const rename = () => {
    const next = window.prompt("Rename", title ?? "");
    if (next) aui.threadListItem.rename(next);
  };

  return (
    <div>
      <button onClick={() => aui.threads.switchToNewThread()}>New chat</button>
      <button disabled={!isSaved} onClick={rename}>
        Rename
      </button>
      <button disabled={!isSaved} onClick={() => aui.threadListItem.delete()}>
        Delete
      </button>
    </div>
  );
}
```

`aui.threadListItem` is the open thread, or the row's thread when the component renders inside a list row. Reach any other one with `aui.threads.item({ id })`.

## Rules

1. **A new thread is not stored until its first message.** Until then its `status` is `"new"`, `remoteId` is `undefined`, and it cannot be renamed, archived or deleted.
2. **`id` is for the interface, `remoteId` for your backend.** A thread started in this session keeps its generated `id` even after it is saved. Put `remoteId` in URLs and requests, and compare `id` with `s.threads.mainThreadId`.
3. **Render rows from `threadIds`, not from `threadItems`.** `threadItems` also contains the unsent draft and the archived threads. `ThreadListPrimitive.Items` handles this for you.
4. **The adapter stores the list, not the messages.** With `useRemoteThreadListRuntime`, messages are saved by the history adapter that `unstable_useAdapters` returns. Pass one, or old threads open empty.
5. **Keep the adapter object stable.** Create it at module scope or in `useMemo`. A new object counts as a different backend and reloads the list.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| Old threads are listed but open empty | No history adapter for the thread, or one that answers `load` with an empty list. See [saving messages](./references/remote-adapter.md#a-complete-adapter). |
| The first message is missing after a reload | It was written before the thread existed. Await `aui.threadListItem.initialize()` and use the `remoteId` it returns. |
| Titles are gone after a reload | `generateTitle` returned a title without storing it. The runtime shows it but does not call `rename`. |
| The list is empty after sign-in | `list()` ran before the user was known. Call `aui.threads.reload()` once they are, see [management](./references/management.md#reload). |
| Opening an archived thread moves it back to the regular list | Switching unarchives by default. Pass `{ unarchive: false }`. |
| Messages appear in the wrong thread with an external store | `threadId` in the adapter and the `messages` you pass come from different state. Read both from one place. |
| A rename or delete seems to do nothing | The call failed. Actions log the error and roll back; the console has the reason. |

## References

- [remote-adapter](./references/remote-adapter.md): saving threads and messages in your database, the browser or your own store.
- [management](./references/management.md): state, titles, paging, reloading, custom fields such as pins, and syncing the URL.
- [custom-ui](./references/custom-ui.md): build the list from primitives, with your own search, groups and rows.

## Related skills

- [runtime](../runtime/SKILL.md): the runtime of each conversation and the state hooks.
- [cloud](../cloud/SKILL.md): managed threads, sign-in and titles.
- [elements](../elements/SKILL.md): install and restyle the ready-made list and sidebar.
