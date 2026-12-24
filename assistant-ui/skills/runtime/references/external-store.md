# ExternalStoreRuntime

`useExternalStoreRuntime(adapter)` shows messages that you keep. The runtime renders what you pass and calls your handlers when the user sends, edits, regenerates or stops; you change your store, and the change comes back as new props.

Choose it when another part of the app needs the messages, or when a server owns the transcript. Otherwise [LocalRuntime](./local-runtime.md) is less work.

## Contents

- [A complete store](#a-complete-store)
- [Handlers](#handlers)
- [Converting messages](#converting-messages)
- [Tools and approvals](#tools-and-approvals)
- [Cancelling](#cancelling)
- [Saving and loading](#saving-and-loading)
- [Branches that survive a reload](#branches-that-survive-a-reload)
- [Resuming a run the server still has](#resuming-a-run-the-server-still-has)
- [Paging, queue and several threads](#paging-queue-and-several-threads)
- [Troubleshooting](#troubleshooting)

## A complete store

The example uses Zustand; any store with an immutable update and a way to read the latest value works the same. It streams, stops, edits, regenerates, runs browser tools and saves after each change. The backend here sends, on every line, all parts of the reply so far. If yours sends deltas, fold them as the adapter in [local-runtime](./local-runtime.md#the-adapter) does.

```ts title="lib/chat-store.ts"
import type { ThreadMessageLike } from "@assistant-ui/react";
import { create } from "zustand";

export type ChatPart = Exclude<ThreadMessageLike["content"], string>[number];

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  createdAt: string;
  parts: readonly ChatPart[];
  outcome?: "stopped" | "failed";
};

export const useChatStore = create(() => ({
  conversationId: "",
  messages: [] as readonly ChatMessage[],
  isLoading: true,
  isRunning: false,
}));

const { getState: read, setState: write } = useChatStore;
const urlOf = (id: string) => `/api/conversations/${encodeURIComponent(id)}`;
let active: AbortController | undefined;

export const createMessage = (
  role: ChatMessage["role"],
  parts: readonly ChatPart[] = [],
): ChatMessage => ({
  id: crypto.randomUUID(),
  role,
  createdAt: new Date().toISOString(),
  parts,
});

// The backend sends all parts of the reply so far on every line.
async function* streamReply(
  messages: readonly ChatMessage[],
  signal: AbortSignal,
) {
  const response = await fetch("/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok || !response.body)
    throw new Error(`The agent returned ${response.status}`);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (buffer + (value ?? "")).split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines)
      if (line.trim()) yield JSON.parse(line) as readonly ChatPart[];
    if (done) return;
  }
}

export const loadConversation = async (conversationId: string) => {
  active?.abort();
  active = undefined;
  write({ conversationId, messages: [], isLoading: true, isRunning: false });
  const response = await fetch(urlOf(conversationId));
  if (!response.ok) throw new Error("Could not load the conversation");
  const messages: ChatMessage[] = await response.json();
  if (read().conversationId === conversationId)
    write({ messages, isLoading: false });
};

export const setMessages = async (messages: readonly ChatMessage[]) => {
  write({ messages });
  const response = await fetch(urlOf(read().conversationId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(messages),
  });
  if (!response.ok) console.error("Could not save the conversation");
};

// Answers `history`, or continues `reply` after its tool calls got results.
export const run = async (
  history: readonly ChatMessage[],
  reply = createMessage("assistant"),
) => {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  const publish = (next: ChatMessage) => {
    reply = next;
    if (active === controller) write({ messages: [...history, reply] });
  };

  write({
    messages: reply.parts.length > 0 ? [...history, reply] : history,
    isRunning: true,
  });
  try {
    const sent = reply.parts.length > 0 ? [...history, reply] : history;
    for await (const parts of streamReply(sent, controller.signal))
      publish({ ...reply, parts });
  } catch {
    if (!controller.signal.aborted) publish({ ...reply, outcome: "failed" });
    else if (reply.parts.length > 0) publish({ ...reply, outcome: "stopped" });
  }
  if (active !== controller) return;
  write({ isRunning: false });
  await setMessages(read().messages);
};

export const stop = () => active?.abort();

export const addToolResult = (
  messageId: string,
  toolCallId: string,
  result: unknown,
  isError: boolean,
) => {
  const { messages } = read();
  const index = messages.findIndex((message) => message.id === messageId);
  const reply = messages[index];
  if (!reply) return;
  const parts = reply.parts.map((part) =>
    part.type === "tool-call" && part.toolCallId === toolCallId
      ? { ...part, result, isError }
      : part,
  );
  const next = { ...reply, parts };
  const isOpen = parts.some(
    (part) => part.type === "tool-call" && part.result === undefined,
  );
  if (isOpen || index < messages.length - 1)
    return setMessages(messages.map((m) => (m === reply ? next : m)));
  return run(messages.slice(0, index), next);
};
```

```tsx title="app/chat-runtime-provider.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { useEffect, type ReactNode } from "react";
import {
  addToolResult,
  createMessage,
  loadConversation,
  run,
  setMessages,
  stop,
  useChatStore,
  type ChatMessage,
} from "@/lib/chat-store";

const STATUS = {
  stopped: { type: "incomplete", reason: "cancelled" },
  failed: { type: "incomplete", reason: "error", error: "The reply failed." },
} as const;

const convertMessage = (message: ChatMessage): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  createdAt: new Date(message.createdAt),
  content: message.parts,
  ...(message.outcome && { status: STATUS[message.outcome] }),
});

const upTo = (parentId: string | null) => {
  const { messages } = useChatStore.getState();
  return messages.slice(0, messages.findIndex((m) => m.id === parentId) + 1);
};

const send = (message: AppendMessage) =>
  run([...upTo(message.parentId), createMessage("user", message.content)]);

export function ChatRuntimeProvider({
  conversationId,
  children,
}: {
  conversationId: string;
  children: ReactNode;
}) {
  const messages = useChatStore((s) => s.messages);
  const isRunning = useChatStore((s) => s.isRunning);
  const isLoading = useChatStore((s) => s.isLoading);

  useEffect(() => {
    loadConversation(conversationId).catch(console.error);
  }, [conversationId]);

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage,
    isRunning,
    isLoading,
    isSendDisabled: isLoading,
    setMessages,
    onNew: send,
    onEdit: send,
    onReload: (parentId) => run(upTo(parentId)),
    onCancel: async () => stop(),
    onAddToolResult: (o) =>
      addToolResult(o.messageId, o.toolCallId, o.result, o.isError),
    unstable_enableToolInvocations: true,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

Render `Thread` inside `ChatRuntimeProvider`. To register tools, pass `config={AuiConfig({ tools: Tools({ toolkit }) })}` to `AssistantRuntimeProvider`.

Keep two properties when you adapt it. Handlers read the store when they run, not the `messages` of the render that created them, so a slow request never writes over newer messages. And a run writes only while it is the active one, so a late chunk of an earlier reply cannot reach the thread.

## Handlers

Only `onNew` is required. A feature without its handler is hidden or disabled.

| Handler | Turns on |
| --- | --- |
| `onNew(message)` | Sending |
| `setMessages(messages)` | Branch switching, deleting, and returning an unanswered question to the composer on cancel |
| `onEdit(message)` | Editing a user message. `message.parentId` is the message before the edited one. |
| `onReload(parentId, config)` | Regenerating. Answer again from `parentId`, dropping what follows it. |
| `onCancel()` | The stop button |
| `onDelete(messageId)` | Deleting through your store instead of `setMessages` |
| `onAddToolResult(options)` | Results from tool UI and browser tools |
| `onRespondToToolApproval(options)` | Allow and deny on an approval |
| `onRefetchThread()` | `aui.threads.reloadMainThread()` in place |
| `onImport(messages)` | `aui.thread.import()` |
| `onVoiceTranscript(message)` | Keeping what was said in a voice session |

- `onNew` and `onEdit` get an `AppendMessage`. Attachments are in `message.attachments`, not in `content`. If your app calls `append` with `startRun: false` or a role other than `user`, add the message without starting a reply.
- Throw `new MessageNotSentError()` from `onNew` when nothing reached the backend, and the draft returns to the composer. After any other error it does not, so show the failure in the thread.
- State goes in as fields: `isRunning`, `isLoading`, `isDisabled` (blocks typing, sending and editing) and `isSendDisabled` (blocks sending only, for example while the user's settings load), plus `suggestions` and `extras`.

## Converting messages

`convertMessage` maps one of your messages to `ThreadMessageLike`. Define it outside the component: converted messages are cached, and a new function on every render throws the cache away.

- **Give every message a stable `id`.** Without one it is numbered by position, and editing, branching and paging in older messages lose their place.
- Pass new objects for changed messages. A message mutated in place keeps its cached conversion, so the screen does not change.
- Leave `status` out for normal replies. The runtime derives `running` for the last reply while `isRunning` is true, `requires-action` while a tool call has no result, and `complete` otherwise. Set it for replies that were stopped or failed.
- In assistant messages, blank text parts are dropped, and so are images whose `image` is not an `https:`, `blob:` or `data:image/` URL.
- Return the files of a user message as `attachments`, in the shape `onNew` received.

If your backend splits one reply over several records, for example a tool call, its result and a text, convert with `useExternalMessageConverter`. It joins neighboring assistant records into one reply and matches results by `toolCallId`:

```tsx title="app/use-converted-messages.ts"
import { useExternalMessageConverter } from "@assistant-ui/react";

type AgentRecord =
  | { id: string; type: "user" | "assistant"; text: string }
  | { id: string; type: "result"; callId: string; output: string };

const convertRecord: useExternalMessageConverter.Callback<AgentRecord> = (
  record,
) =>
  record.type === "result"
    ? { role: "tool", toolCallId: record.callId, result: record.output }
    : { id: record.id, role: record.type, content: record.text };

export const useConvertedMessages = (
  messages: AgentRecord[],
  isRunning: boolean,
) =>
  useExternalMessageConverter({ callback: convertRecord, messages, isRunning });
```

Pass the result as `messages` and leave `convertMessage` out. `setMessages` then receives converted messages; `getExternalStoreMessages(message)` returns the records behind each of them.

## Tools and approvals

A tool call is a part with `toolCallId`, `toolName` and `args`. Set `result` on the same part when it is known. Backend tools need nothing more.

- **Browser tools.** With `unstable_enableToolInvocations: true`, the runtime runs the `execute` of a matching toolkit entry once the reply that contains the call has ended, and hands the result to `onAddToolResult`. `isRunning` stays true for the UI while the tool works. Leave the option off if your backend runs the tools or your own code already executes them, or they run twice.
- **Tools the user answers.** `addResult` in a tool UI ends in the same `onAddToolResult`.
- **Approvals.** Put `approval: { id }` on the call and implement `onRespondToToolApproval({ approvalId, approved, reason })`. Send the decision to the backend, write `approved` into the part's `approval`, and let the backend continue. A rejected promise leaves the buttons usable for another try. A call with an approval is never executed in the browser.

After a result, continue the run yourself, as `addToolResult` above does once no call is open.

## Cancelling

`onCancel` stops your request. The runtime then settles the thread:

- With text already received, the reply stays as your store has it. Record that it was stopped, or it looks complete.
- With no reply yet and `setMessages` present, the runtime takes a plain text question out of the thread, puts its text back into an empty composer and calls `setMessages` with the shorter list. Do not remove the message yourself.

This is why the store above adds the reply on its first content and not when the request starts. While `isRunning` is true and the last message is the user's, the runtime shows a placeholder reply on its own.

A backend that delivers late tool calls from a stopped run should also set `activeRunId` on the adapter and `metadata.runId` on its messages, so those calls are not executed.

## Saving and loading

You own persistence. The example saves the whole list after each run and each change made by the runtime.

- Set `isLoading: true` until the stored messages are in. It shows the loading state, and it marks the tool calls in them as history. Without it, an unanswered browser tool from an earlier visit is executed again.
- Nothing here reads a `history` adapter. Load and save through your store.
- Do not save after a failed load. The example leaves `isLoading` and `isSendDisabled` on, so an empty list never replaces a conversation that exists.

## Branches that survive a reload

With `messages`, the runtime remembers replaced messages for the session, so the branch picker works after an edit or a regeneration, but your store only holds the visible path. To keep every branch, store each message with its `parentId` and pass the tree as `messageRepository` instead of `messages`:

```tsx
import {
  ExportedMessageRepository,
  useExternalStoreRuntime,
  type ThreadMessage,
} from "@assistant-ui/react";
import { useMemo } from "react";

// stored: { parentId, message: ThreadMessageLike }[], parents first
const messageRepository = useMemo(
  () => ExportedMessageRepository.fromBranchableArray(stored, { headId }),
  [stored, headId],
);
const runtime = useExternalStoreRuntime<ThreadMessage>({
  messageRepository,
  setMessages: (messages) => setHeadId(messages.at(-1)?.id ?? null),
  onDelete: (messageId) => {
    const parentId =
      stored.find((item) => item.message.id === messageId)?.parentId ?? null;
    setStored((items) =>
      items
        .filter((item) => item.message.id !== messageId)
        .map((item) =>
          item.parentId === messageId ? { ...item, parentId } : item,
        ),
    );
    if (headId === messageId) setHeadId(parentId);
  },
  onNew,
});
```

Every message needs an `id`. `headId` is the last message of the visible branch, and `setMessages` reports the new path when the user switches. It also enables deleting, so this form needs `onDelete`: moving the head alone would bring a deleted message back.

## Resuming a run the server still has

Set `canResume: true` only while the backend holds a run it can replay for the open thread, and implement `onResume` to reconnect to it, writing into the same assistant message. `s.thread.canResume` then turns true when nothing is running, and `ComposerPrimitive.Resume` offers it as long as the composer is empty. Clear the flag when the run finishes, expires, or the thread changes. An ordinary cancelled reply is not resumable.

## Paging, queue and several threads

- **Long conversations.** Load the latest page first, set `hasEarlier` while older messages exist, and prepend them in `onLoadEarlier`, to the store's current messages. `ThreadPrimitive.LoadEarlier` is the button, and the viewport keeps its place.
- **Sending during a run.** The composer cannot send while `isRunning` is true. `createMessageQueue({ run })` builds an adapter for the `queue` option, which holds messages between `notifyBusy()` and `notifyIdle()`. The full wiring is in the [external store guide](https://www.assistant-ui.com/docs/runtimes/custom/external-store).
- **Several threads.** Pass `adapters: { threadList }`, see [threads in your own store](../../thread-list/references/remote-adapter.md#threads-in-your-own-store).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| New text does not appear | A message or the array was mutated. Create new ones. |
| A reply overwrites newer messages | A handler used `messages` from its closure. Read the store inside the handler. |
| Edit, regenerate, stop or branch controls are missing | The handler is not set. |
| A stopped reply looks finished | `convertMessage` returns no `status` for it. |
| The question leaves the thread on stop | Intended while no reply had started, see [Cancelling](#cancelling). |
| Warning about a duplicate message id | Two messages share an id. The runtime keeps the last one. |
