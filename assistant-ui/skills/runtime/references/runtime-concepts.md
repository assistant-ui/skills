# Runtime concepts

How the pieces fit, and what an app sees while a reply runs, stops, or breaks off.

## Contents

- [Runtime object and client](#runtime-object-and-client)
- [Provider layout](#provider-layout)
- [Capabilities](#capabilities)
- [Sending and running](#sending-and-running)
- [Message tree and branches](#message-tree-and-branches)
- [Run state and cancelling](#run-state-and-cancelling)
- [Interrupted and resumable runs](#interrupted-and-resumable-runs)
- [Holding on to one thread](#holding-on-to-one-thread)
- [Refreshing the open thread](#refreshing-the-open-thread)
- [unstable_ names](#unstable_-names)

## Runtime object and client

A runtime hook returns an `AssistantRuntime`. You hand it to the provider and rarely touch it again. Below the provider, components use the client from `useAui()`, whose scopes (`threads`, `threadListItem`, `thread`, `message`, `composer` and others) resolve to whatever surrounds the component.

| | `runtime` object | `aui` client |
| --- | --- | --- |
| Where you have it | In the component that calls the runtime hook | In every component under the provider |
| Reading state | `runtime.thread.getState()`, a plain snapshot | `useAuiState((s) => s.thread.isRunning)`, reactive |
| Knows the current message or list row | No | Yes, from where the component renders |
| Thread list actions | Return promises you can await | Typed as `void`; a failure is logged to the console |

Use the client by default. Use the runtime object to await a switch or a rename, or to keep hold of one particular thread.

The two `getState()` results have different types; see [types](./types.md).

## Provider layout

- Put `AssistantRuntimeProvider` above everything that shows chat state, including a header or a sidebar outside `Thread`.
- One provider is one runtime. Two chats on a page that should not share a conversation need two providers.
- Extra scopes go in the provider's `config`, built with `AuiConfig({ ... })`. The runtime adds its own `threads`, `thread`, `threadListItem`, `composer`, `modelContext` and `suggestions` next to them.
- The runtime provider isolates: it does not inherit scopes from an `AuiProvider` above it, and says nothing about it. Nest `<AuiProvider extends={aui} config={config}>` inside instead.
- A nested scope replaces the outer one of the same name for its subtree. Everything else is inherited.
- `extends={null}` starts an empty client on purpose, for example for a preview that must not reach the surrounding chat.
- A config is plain data. It may be a module constant or built on every render; state inside its scopes survives either way.

## Capabilities

`s.thread.capabilities` says what the current runtime can do. Primitives and installed elements read it to disable or hide controls, so a missing button usually means a missing adapter or handler.

| Flag | `useLocalRuntime` | `useExternalStoreRuntime` |
| --- | --- | --- |
| `edit`, `reload`, `cancel` | Always | `onEdit`, `onReload`, `onCancel` |
| `switchToBranch` | Always | `setMessages` |
| `switchBranchDuringRun` | Always | Never |
| `delete` | When the history adapter has `delete` | `onDelete` or `setMessages` |
| `attachments`, `speech`, `dictation`, `voice`, `feedback` | The adapter of that name | The adapter of that name |
| `queue` | `unstable_enableMessageQueue` | `queue` |
| `answerToolCall` | Always | `onAddToolResult`, `onResumeToolCall`, `onRespondToToolApproval` or `unstable_enableToolInvocations` |
| `refetchThread` | Never | `onRefetchThread` |

## Sending and running

`aui.thread.append(message)` adds a message to the open thread. A string becomes a user message; the object form is `{ role, content, attachments, metadata, runConfig, parentId, startRun }`.

- A user message starts a reply. Other roles do not. Set `startRun` to decide yourself.
- `append` ignores what the user has typed. To send the composer's draft, call `aui.composer.send()`; to propose text, `aui.composer.setText(text)`.
- `Send` is disabled during a run unless the runtime has a queue, but `append` is not. On `LocalRuntime` it cancels the running reply and answers the new message, so check `s.thread.isRunning` first if that is not what you want.
- `aui.thread.startRun({ parentId })` answers again from an existing message without adding one.
- `runConfig.custom` carries per-run settings such as a chosen model. Set it with `aui.composer.setRunConfig({ custom: { model } })` and read it in the adapter as `runConfig.custom`.

## Message tree and branches

Messages form a tree. `s.thread.messages` is the path from the root to the selected leaf. Editing a user message or regenerating a reply adds a sibling, so `s.message.branchCount` goes above 1 and `BranchPickerPrimitive` becomes useful. `parentId: null` means a new root, while leaving `parentId` out of `append` means the end of the current path.

`aui.thread.export()` returns the whole tree as `{ headId, messages: [{ parentId, message }] }`, which `aui.thread.import()` accepts. Dates become strings in JSON, so turn `message.createdAt` back into a `Date` before importing.

## Run state and cancelling

| Question | Read |
| --- | --- |
| Is this tab streaming a reply? | `s.thread.isRunning` |
| Where does the latest reply stand, including runs elsewhere? | `s.thread.runState`: `"in-progress"`, `"interrupted"` or `undefined` |
| Is there something the stop button can stop? | `s.composer.canCancel` |
| How did one reply end? | `s.message.status` |

`canCancel` on the thread composer is true while a cancellable reply runs, and also while a sent message is still uploading its attachments, before `isRunning` turns true. Drive a stop button from `canCancel` and call `aui.composer.cancel()`, or use `ComposerPrimitive.Cancel`, which does both. Cancelling during the upload puts the text and files back into the composer.

What cancelling a running reply leaves behind:

- On `LocalRuntime` and the AI SDK runtime, text already received stays, with `status` `{ type: "incomplete", reason: "cancelled" }`. An external store records this itself.
- On an external store with `setMessages`, a plain text question that got no answer yet moves back into the composer and leaves the thread, provided the composer is empty.
- A reply paused on a tool (`requires-action`) is not running, so `isRunning` and `canCancel` are both false and there is nothing to stop. On `LocalRuntime`, sending another message ends the pause and marks its open approvals as cancelled.

## Interrupted and resumable runs

Two features share the word resume. They cover different failures.

**A run that died before it stored a reply.** With Assistant Cloud, the tab that runs a reply holds a lease on the thread and renews it while it works. Other tabs and later visits read that lease:

- `runState` `"in-progress"` with `isRunning` false means another tab or session is writing the reply. This tab cannot stop it. The thread updates itself when the reply is stored; `ActionBarPrimitive.RefreshRun` reads it now.
- `runState` `"interrupted"` means the run stopped renewing its lease, because its tab closed or lost its connection, before any content was stored. `ThreadPrimitive.Resume` calls the model again from the user's message, so the answer is its first reply and adds no branch.
- A reply that stored some content before it broke off is an ordinary error, and Regenerate answers it on a new branch.

```tsx title="components/reply-status.tsx"
import { ThreadPrimitive, useAuiState } from "@assistant-ui/react";

export function ReplyStatus() {
  const state = useAuiState((s) =>
    s.thread.messages.at(-1)?.role === "user" && !s.thread.isRunning
      ? s.thread.runState
      : undefined,
  );
  if (state === "in-progress")
    return <p role="status">Generating in another tab</p>;
  if (state === "interrupted")
    return (
      <div role="alert">
        This reply was interrupted.
        <ThreadPrimitive.Resume>Resume</ThreadPrimitive.Resume>
      </div>
    );
  return null;
}
```

Render it after the messages; the installed `Thread` already does. Without a runtime that tracks runs elsewhere, `runState` is only ever `"in-progress"` during a local run.

**A stream the server still holds.** If the backend keeps generating after the client disconnects, the client can reconnect to the same stream. `s.thread.canResume` reports it and `ComposerPrimitive.Resume` triggers it. It takes a server that can replay the run, plus `canResume` and `onResume` on an external store, or a resumable transport with the AI SDK. See [external-store](./external-store.md#resuming-a-run-the-server-still-has) and [resumable streams](../../streaming/references/resumable.md).

`LocalRuntime` has no `canResume`. Call `aui.thread.resumeRun({ parentId, stream })` with a generator that reads the running job, or let the history adapter do it, see [adapters](./adapters.md#history).

## Holding on to one thread

After the user switches threads, `aui.thread` points at the newly selected one, even in a callback created earlier. Async work that must end in the conversation where it began needs a handle taken at the start.

```tsx title="lib/import-report.ts"
import type { AssistantRuntime } from "@assistant-ui/react";

export async function importReport(
  runtime: AssistantRuntime,
  loadReport: () => Promise<string>,
) {
  const threadId = runtime.threads.mainItem.getState().id;
  const thread = runtime.threads.getById(threadId);
  const report = await loadReport();
  thread.append({ role: "user", content: [{ type: "text", text: report }] });
}
```

A list item handle works the same way: `aui.threads.item({ id })` keeps pointing at that thread.

## Refreshing the open thread

`aui.threads.reloadMainThread()` reads the open thread again after its server state changed without a stream, for example when another process raised an approval. `aui.threads.reload()` only refreshes the list. [Thread list management](../../thread-list/references/management.md) covers both.

## unstable_ names

An API with the `unstable_` prefix is public and supported, but its shape may change in any release, including a patch. Keep such calls in one module so a change touches one file.
