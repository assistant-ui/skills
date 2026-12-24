# Persistence

What Assistant Cloud stores for a chat, when it stores it, and what a user sees when a run is interrupted. The runtime makes all of these calls once it has a `cloud` client.

- [When things are written](#when-things-are-written)
- [Threads](#threads)
- [Branches](#branches)
- [Stored formats](#stored-formats)
- [Runs in other tabs and interrupted replies](#runs-in-other-tabs-and-interrupted-replies)
- [Titles](#titles)
- [Attachments](#attachments)
- [Deleting and retention](#deleting-and-retention)
- [Errors](#errors)

## When things are written

| Moment | What Cloud gets |
| --- | --- |
| The page loads | Requests for the newest 20 active and 20 archived threads |
| The user sends the first message | A new thread, then a title request. An unused new chat leaves nothing behind. |
| A run starts | A run lease, which tells other tabs that the thread is being answered |
| The run streams | The partial reply, about every 20 seconds |
| The run settles | The final messages and one run report |
| The user edits, regenerates, copies, stops or rates | A new branch, an engagement event or a feedback score |

A tool result, approval answer or recorded interaction that arrives later updates the stored message in place.

## Threads

A thread list item has a Cloud id (`remoteId`) and, if you set one, your own id (`externalId`, stored as `external_id`). `useChatRuntime` creates threads without an `external_id`. To tie Cloud threads to records in your own system, compose the list yourself and pass `create`, as [custom-persistence](./custom-persistence.md) shows.

`external_id` is not unique. Creating with `upsert: true` returns the workspace's existing thread for that id instead of making a second one:

```ts
import { AssistantCloud } from "assistant-cloud";

export async function openOrderThread(cloud: AssistantCloud, orderId: string) {
  const { thread_id } = await cloud.threads.create({
    last_message_at: new Date(),
    external_id: `order:${orderId}`,
    upsert: true,
    metadata: { source: "orders" },
  });
  return thread_id;
}
```

`metadata` holds up to 16 string values (keys up to 64 characters, values up to 512). An update replaces the whole object. In the UI it is the thread's `custom` data.

To keep the selected thread in the URL, use `onThreadIdChange` on `useChatRuntime`, which reports the Cloud thread id. `AISDKThreads` also takes a controlled `threadId`; `useChatRuntime` does not.

## Branches

Messages form a tree through `parent_id`. An edit or a regeneration adds a sibling under the same parent, so earlier answers stay and `BranchPickerPrimitive` can switch between them after a reload.

The selected branch is not stored. A reload opens the longest branch, and the newest one when two are equally long. If a user edits an early message in a long conversation, the reload therefore shows the old branch until the new one is as long.

To store messages yourself, pass the Cloud id of the parent, or `parent_external_id` when you address messages by your own ids. Both ids must be in the same thread.

## Stored formats

| Runtime | `format` | `content` |
| --- | --- | --- |
| `useChatRuntime`, `AISDKThreads` | `ai-sdk/v6` | An AI SDK `UIMessage` without its `id` |
| Every other runtime | `aui/v0` | An assistant-ui message: `role`, `content` parts, `status`, `metadata` |

`ai-sdk/v6` names the stored shape, not the installed AI SDK version. AI SDK 7 apps write it too.

Reading with `format: "ai-sdk/v6"` converts `aui/v0` rows. There is no conversion in the other direction, so a thread the AI SDK runtime wrote opens empty in `useLocalRuntime`. Read a whole thread page by page:

```ts
import { AssistantCloud, type CloudMessage } from "assistant-cloud";

export async function readThread(cloud: AssistantCloud, threadId: string) {
  const messages: CloudMessage[] = [];
  for await (const page of cloud.threads.messages.listPages(
    threadId,
    "ai-sdk/v6",
  ))
    messages.push(...page.messages);
  return messages.reverse();
}
```

Rows arrive with the deepest message first, so the reversed list puts every parent before its children. Attachment URLs in it are signed for 15 minutes.

## Runs in other tabs and interrupted replies

A run belongs to the tab that started it. That tab holds the thread's run lease and sends a heartbeat every 20 seconds. Other tabs and devices read from it whether the reply is still being written.

`s.thread.runState` describes the latest reply:

| `runState` | Meaning | What the user can do |
| --- | --- | --- |
| `"in-progress"` | A run is active in this tab (`s.thread.isRunning`) or in another one | Wait. This tab cannot stop a run in another tab. |
| `"interrupted"` | The run stopped before it stored anything, for example because the tab closed | `ThreadPrimitive.Resume` answers the last message again |
| `undefined` | Settled, or it stopped after it stored part of a reply | That part shows as an error message. Regenerate starts a new branch. |

The copied `Thread` element shows all three. In a thread of your own, render the first two after `ThreadPrimitive.Messages`:

```tsx title="components/reply-status.tsx"
import { ThreadPrimitive, useAuiState } from "@assistant-ui/react";

export function ReplyStatus() {
  const state = useAuiState((s) =>
    s.thread.messages.at(-1)?.role === "user" && !s.thread.isRunning
      ? s.thread.runState
      : undefined,
  );

  if (state === "in-progress")
    return <p role="status">Generating in another tab…</p>;
  if (state === "interrupted")
    return (
      <div role="alert">
        This response was interrupted before it finished.
        <ThreadPrimitive.Resume>Resume</ThreadPrimitive.Resume>
      </div>
    );
  return null;
}
```

- **Resume runs the model again.** It does not continue the lost stream. To keep the original run going while the browser is closed, either make the stream resumable ([streaming](../../streaming/SKILL.md)) or let your server own the run ([custom-persistence](./custom-persistence.md#runs-your-server-holds)).
- **A stored partial reply from another tab** has the error code `run_in_progress` while it is being written, and `run_stale` once it is interrupted. `ActionBarPrimitive.RefreshRun` reads it again; the thread also polls on its own.
- **How long a run may be silent.** A run reads as interrupted after 50 seconds without a heartbeat. `staleAfter` on `useCloudThreadListAdapter` raises that; the runtime hooks have no such option.
- **Two tabs answering one thread.** The newest run wins. The other tab's reply is kept as a branch.

## Titles

Cloud writes a title from the first user message, using a small model it hosts. The runtime asks for it right after the first send, and once more after the first run if the thread still has none. The model, language and length are under **Settings › Thread titles**.

```tsx title="components/thread-title-actions.tsx"
import { useAui } from "@assistant-ui/react";

export function ThreadTitleActions() {
  const aui = useAui();
  return (
    <button
      type="button"
      onClick={() => aui.threadListItem.rename("Refund for order 1042")}
    >
      Rename
    </button>
  );
}
```

- A rename always wins over an automatic title, and an automatic title never replaces an existing one.
- `aui.threadListItem.generateTitle()` asks again. It returns the current title if there is one.
- A first message without text, such as an image alone, never gets a title. Rename the thread, or show a fallback with `<ThreadListItemPrimitive.Title fallback="New Chat" />`.
- Titles from the hosted model count toward a monthly allowance (500 on Free). Past it, threads stay untitled until the next month. Titles on your own LLM provider are not limited.
- A thread that a server created gets its title when the server stores the user message. The app shows it the next time the list loads.

## Attachments

With `cloud` set, the AI SDK, local, AG-UI, A2A and Eve runtimes upload composer files to Cloud storage. An image becomes an `image` part and any other file a `file` part, both holding a URL. LangGraph, LangChain, ADK, OpenCode and Pi keep the adapter you pass in `adapters.attachments`.

- Accepted: images, PDF, plain text, CSV, RTF, Word, Excel, PowerPoint and OpenDocument files, up to 25 MiB. The picker accepts `*`, so an unsupported file fails at upload with `Unsupported attachment type`.
- URLs are signed for 15 minutes and signed again on every read. Never save one; keep the `key` and request a new URL.
- Passing `adapters: { attachments }` to the runtime replaces the Cloud adapter.

Upload a file outside the composer:

```ts
import { AssistantCloud } from "assistant-cloud";

export async function uploadFile(cloud: AssistantCloud, file: File) {
  const upload = await cloud.files.generatePresignedUploadUrl({
    filename: file.name,
  });
  const response = await fetch(upload.signedUrl, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
  return upload.key ? { key: upload.key } : { url: upload.publicUrl };
}
```

Pass the result to `cloud.files.generatePresignedDownloadUrl(...)` for a read URL. The upload URL is signed for the content type of the file name's extension, so the `PUT` must send that type.

## Deleting and retention

| Action | Removed | Kept |
| --- | --- | --- |
| Delete a thread | The thread and its messages | Runs, spans, scores |
| Retention, in **Settings › General** | Threads past the window with their messages, and the text inside their spans | Runs without that text, scores, daily totals |
| Erase a user, through the [REST API](./api-and-cli.md#erase-a-user) | Their threads, scores and events | Runs, attributed to `usr_deleted` |

Retention counts from a thread's last message. The default is forever. A shorter window takes effect after 24 hours and can be cancelled until then. None of the three is documented to delete uploaded files. A single message can be deleted only when no stored message follows it on any branch.

## Errors

```ts
import { AssistantCloud, CloudAPIError } from "assistant-cloud";

export async function findThread(cloud: AssistantCloud, threadId: string) {
  try {
    return await cloud.threads.get(threadId);
  } catch (error) {
    if (error instanceof CloudAPIError && error.status === 404) return null;
    throw error;
  }
}
```

A 404 also means that the thread is in another workspace. `CloudAPIError` carries the server's `error` string in `code`. `CloudResponseError` means that a successful answer did not have the expected shape.

A failed history write never blocks the chat; every runtime logs it to the console. `useLocalRuntime` also emits `thread.historyWriteError` for the open thread, so the UI can warn that a message was not saved:

```tsx title="components/unsaved-warning.tsx"
import { useState } from "react";
import { useAuiEvent } from "@assistant-ui/react";

export function UnsavedWarning() {
  const [message, setMessage] = useState<string>();
  useAuiEvent("thread.historyWriteError", (event) => setMessage(event.message));
  return message ? <p role="alert">Not saved: {message}</p> : null;
}
```

More: [Threads](https://www.assistant-ui.com/docs/cloud/threads), [Messages](https://www.assistant-ui.com/docs/cloud/messages), [Thread titles](https://www.assistant-ui.com/docs/cloud/thread-titles), [Attachments](https://www.assistant-ui.com/docs/cloud/attachments), [Retention](https://www.assistant-ui.com/docs/cloud/retention).
