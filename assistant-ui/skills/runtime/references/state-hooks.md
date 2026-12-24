# State hooks

`useAuiState`, `useAui` and `useAuiEvent`, imported from `@assistant-ui/react`, are how your components read, change and follow a chat. All three need `AssistantRuntimeProvider` above them.

## Contents

- [Scopes](#scopes)
- [useAuiState](#useauistate)
- [useAui](#useaui)
- [Scopes that may be missing](#scopes-that-may-be-missing)
- [Which thread, which message](#which-thread-which-message)
- [useAuiEvent](#useauievent)
- [Another React root or plain code](#another-react-root-or-plain-code)

## Scopes

A scope is a named part of the state with its own actions. A component sees the scopes of everything it renders inside.

| Scope | Available | State you read most | Actions |
| --- | --- | --- | --- |
| `threads` | Everywhere | `mainThreadId`, `newThreadId`, `threadIds`, `archivedThreadIds`, `threadItems`, `isLoading`, `hasMore` | `switchToThread(id)`, `switchToNewThread()`, `item(selector)`, `reload()`, `loadMore()` |
| `threadListItem` | Everywhere (the open thread), and per row of a thread list | `id`, `remoteId`, `title`, `status`, `isRunning`, `custom` | `switchTo()`, `rename(title)`, `archive()`, `unarchive()`, `delete()`, `initialize()` |
| `thread` | Everywhere | `messages`, `isRunning`, `runState`, `isEmpty`, `isLoading`, `capabilities`, `suggestions`, `tasks` | `append(message)`, `cancelRun()`, `startRun(config)`, `message(selector)`, `composer()`, `export()`, `import(data)`, `reset()` |
| `composer` | Everywhere (the main input), and per message (its edit input) | `text`, `attachments`, `isEmpty`, `canSend`, `canCancel`, `queue`, `quote`, `dictation` | `setText(text)`, `send()`, `cancel()`, `addAttachment(file)`, `setRunConfig(config)`, `reset()` |
| `message` | Inside `ThreadPrimitive.Messages` | `id`, `role`, `parts`, `status`, `isLast`, `branchNumber`, `branchCount`, `isCopied`, `isHovering`, `metadata` | `reload()`, `switchToBranch({ position })`, `submitFeedback({ type })`, `getCopyText()`, `part(selector)`, `composer()`, `delete()` |
| `part` | Inside `MessagePrimitive.Parts` or `GroupedParts` | `type`, `status`, and the fields of that part type | `addToolResult(result)`, `respondToToolApproval(response)`, `resumeToolCall(payload)` |
| `attachment` | Inside the `Attachments` primitives of a composer or message | `name`, `type`, `contentType`, `status` | `remove()` |
| `suggestions`, `suggestion` | Everywhere, and inside `ThreadPrimitive.Suggestions` | `suggestions`; `title`, `label`, `prompt` | `suggestions.suggestion({ index })` |
| `queueItem` | Inside `ComposerPrimitive.Queue` | `parts` | `move(placement)`, `remove()` |
| `tools`, `modelContext` | Everywhere | `toolUIs`; `toolNames`, `modelName` | `modelContext.register(provider)` |

Every scope also has `getState()`. The exact shapes are in the types of `AssistantState` and `AssistantClient`.

## useAuiState

```tsx title="components/thread-facts.tsx"
import { useAuiState } from "@assistant-ui/react";
import { useMemo } from "react";

export function ThreadFacts() {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const lastRole = useAuiState((s) => s.thread.messages.at(-1)?.role);
  const canSend = useAuiState((s) => !s.thread.isRunning && s.composer.canSend);

  const messages = useAuiState((s) => s.thread.messages);
  const questions = useMemo(
    () => messages.filter((message) => message.role === "user"),
    [messages],
  );

  return (
    <p>
      {questions.length} questions, last from {lastRole ?? "nobody"},{" "}
      {isRunning ? "running" : canSend ? "ready to send" : "idle"}
    </p>
  );
}
```

The result is compared with `Object.is`, and the component re-renders when it differs.

- **Allowed results:** a primitive, a boolean over several fields, or a value the store already holds, such as `s.thread.messages`, `s.message.metadata` or `s.threadListItem.custom`. Stored references change only when their content changes.
- **Not allowed:** an object or array built in the selector. `{ a, b }`, `[a, b]`, spreads, `filter`, `map` and `?? []` all return something new on each call and end in "Maximum update depth exceeded". For a default, select first and fall back outside: `useAuiState((s) => s.optional.message?.parts) ?? EMPTY`.
- **Not allowed:** returning the whole state (`(s) => s`), which throws.
- **Select narrowly.** `s.thread` works, but re-renders on every streamed token and keystroke. Take the field you use.
- Read every changing value from `s`. A selector may use props and other render values, but one that closes over a ref or a module variable does not re-run when that changes.

`AuiIf` renders children for a condition over the same state:

```tsx
import { AuiIf } from "@assistant-ui/react";

const EmptyHint = () => (
  <AuiIf condition={(s) => s.thread.isEmpty}>
    <p>Ask anything about your orders.</p>
  </AuiIf>
);
```

## useAui

```tsx title="components/message-tools.tsx"
import { useAui } from "@assistant-ui/react";

export function MessageTools() {
  const aui = useAui();

  const quoteInReply = () => {
    const text = aui.message.getCopyText();
    const input = aui.thread.composer();
    input.setText(`> ${text}\n\n${input.getState().text}`);
  };

  return (
    <>
      <button onClick={() => aui.message.reload()}>Try again</button>
      <button onClick={quoteInReply}>Quote</button>
    </>
  );
}
```

- Use each scope as a property at the moment you need it: `aui.message.reload()`. Do not destructure actions out of `aui`.
- `aui` keeps its identity while values change and gets a new one on structural changes such as a thread switch, so it is a correct and cheap effect dependency.
- `getState()` in a handler or effect returns the current snapshot. In render it goes stale; use `useAuiState` there.
- Reach an item you are not inside with a selector: `aui.thread.message({ id })` or `({ index })`, `aui.message.part({ toolCallId })`, `aui.threads.item({ id })`. An id that does not exist throws.
- Thread and list actions are typed as `void`. When you need to know that a switch or rename finished, watch the state, or call the runtime object, see [runtime-concepts](./runtime-concepts.md#runtime-object-and-client).

## Scopes that may be missing

Reading `s.message` or calling `aui.message` outside a message throws. A component that renders both inside and outside uses the optional view, where a missing scope is `undefined`:

```tsx
import { useAui, useAuiState } from "@assistant-ui/react";

export function CopyLatest() {
  const aui = useAui();
  const role = useAuiState((s) => s.optional.message?.role);

  return (
    <button
      onClick={() => {
        const message =
          aui.optional.message ?? aui.thread.message({ index: 0 });
        void navigator.clipboard.writeText(message.getCopyText());
      }}
    >
      {role ? "Copy this message" : "Copy the first message"}
    </button>
  );
}
```

The accessors are proxies and always truthy, so `if (aui.message)` is always true. `aui.message.source` is `null` for a missing scope, which is the same check spelled out.

## Which thread, which message

- `s.threadListItem.id` identifies the thread for keys and comparisons in this session, and matches `s.threads.mainThreadId` for the open one. A thread started here has a generated local id for as long as the page lives.
- `s.threadListItem.remoteId` is the id in your backend. It is `undefined` until the thread is created there. Put this one in URLs and requests.
- `aui.threadListItem.initialize()` creates the thread if needed and resolves to `{ remoteId, externalId }`. Await it before a request that needs the id.
- Inside a thread list row, `threadListItem` is that row. Elsewhere it is the open thread. `s.threads.mainThreadId` is always the open thread.
- `s.message.id` identifies the message, `s.message.index` its position in the visible branch.

## useAuiEvent

```tsx title="components/chat-telemetry.tsx"
import { useAuiEvent } from "@assistant-ui/react";

export function ChatTelemetry() {
  useAuiEvent("composer.send", ({ threadId, chars }) => {
    console.log("sent", { threadId, chars });
  });

  useAuiEvent({ scope: "*", event: "thread.runEnd" }, ({ threadId }) => {
    console.log("finished, open or not", threadId);
  });

  return null;
}
```

The latest callback always runs, so it needs no `useCallback`. Events are delivered just after the change, not during it.

A plain name listens to the instance of that scope around the component. `"thread.runEnd"` in a header therefore reports the open thread only, and `"message.copied"` outside a message throws. `{ scope: "*", event }` listens to every instance; `{ scope: "thread", event: "message.copied" }` to every message of the thread. The event name `"*"` receives everything as `{ event, payload }`.

| Event | Payload besides `threadId` |
| --- | --- |
| `threads.selectionChanged` | `previousThreadId`. Not fired for the thread selected on mount, but fired when a deep-linked thread replaces the initial empty one. |
| `thread.runStart`, `thread.runEnd`, `thread.cancelRun` | |
| `thread.initialize` | Fires before the first message or run of a new thread, and when the messages of a saved thread load. Do not count new threads with it. |
| `thread.toolApprovalAnswered` | `messageId`, `toolCallId`, `toolName`, `approved` |
| `thread.historyWriteError` | `operation`, `messageIds`, `message`. A `LocalRuntime` history write failed. |
| `thread.voiceStarted`, `thread.modelContextUpdate` | |
| `composer.send` | `chars`, `attachments`, `suggestion`, and `messageId` for an edit |
| `composer.textChange` | `text`, `origin` (`user`, `recall`, `send`, `return`, `reset`, `external`), `messageId` for an edit |
| `composer.attachmentAdd`, `composer.attachmentAddError` | `contentType`; the error also has `reason` and `message` |
| `composer.cancel` | |
| `message.reload`, `message.branchSwitched`, `message.copied`, `message.speak`, `message.error` | `messageId` |

Render from state and use events for side effects: a badge reads `isRunning`, a toast listens to `thread.runEnd`.

## Another React root or plain code

A devtools panel, a portal in another root or an analytics module cannot call `useAui`. Publish what they need from a component under the provider.

```tsx title="components/publish-run-state.tsx"
import { useAui } from "@assistant-ui/react";
import { useEffect } from "react";

let isRunning = false;
const listeners = new Set<() => void>();

export const runState = {
  getSnapshot: () => isRunning,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export function PublishRunState() {
  const aui = useAui();
  useEffect(() => {
    const publish = () => {
      const next = aui.thread.getState().isRunning;
      if (next === isRunning) return;
      isRunning = next;
      for (const listener of listeners) listener();
    };
    publish();
    return aui.subscribe(publish);
  }, [aui]);
  return null;
}
```

The other root reads it with `useSyncExternalStore(runState.subscribe, runState.getSnapshot, () => false)`. Publish primitives or cached objects, since a snapshot built anew on every call loops.
