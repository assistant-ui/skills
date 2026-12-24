# Types

Which type name fits a value, and the shapes you meet when you read or build messages. All names here come from `@assistant-ui/react`.

## Contents

- [Store values and runtime snapshots](#store-values-and-runtime-snapshots)
- [Which message type](#which-message-type)
- [Parts](#parts)
- [Status](#status)
- [Metadata](#metadata)
- [Attachments](#attachments)

## Store values and runtime snapshots

Both the client and the runtime object have `getState()`, and the two return different things. Decide by where the value comes from:

- From `useAuiState`, from `aui.<scope>.getState()`, or from a primitive's render function: a **store value**, with the short name.
- From `runtime.thread.getState()`, `runtime.threads.mainItem.getState()` or any other `*Runtime` object: a **runtime snapshot**, with `Runtime` in the name.

```ts title="lib/describe.ts"
import type {
  AssistantClient,
  AssistantRuntime,
  ThreadRuntimeState,
  ThreadState,
} from "@assistant-ui/react";

export const isBlank = (thread: ThreadState) => thread.isEmpty;

export const isIdle = (thread: ThreadRuntimeState) => !thread.isRunning;

export function describe(aui: AssistantClient, runtime: AssistantRuntime) {
  return {
    blank: isBlank(aui.thread.getState()),
    idle: isIdle(runtime.thread.getState()),
  };
}
```

| Store value | Runtime snapshot | Only in the store value | Only in the snapshot |
| --- | --- | --- | --- |
| `ThreadState` | `ThreadRuntimeState` | `isEmpty`, `tasks`, `composer`; its messages are `MessageState` | |
| `MessageState` | `MessageRuntimeState` | `parts`, `composer`, `isCopied`, `isHovering`, `submission` | |
| `ComposerState` | `ComposerRuntimeState` (`ThreadComposerState` or `EditComposerState`) | | `parentId` and `sourceId` on an edit composer |
| `AttachmentState` | `AttachmentRuntimeState` | | `source` |
| `ThreadListItemState` | `ThreadListItemRuntimeState` | | `isMain` |
| `ThreadsState` | `ThreadListState` | `main`; `threadItems` is an array | `threadItems` is a record by id |
| `PartState` | `MessagePartState` | | |

What the compiler says about a wrong pair:

- `Type 'ThreadRuntimeState' is missing the following properties from type 'ThreadState': isEmpty, tasks, composer` means a snapshot reached code that expects a store value.
- `Property 'isMain' does not exist on type 'ThreadListItemState'` means the value is a store value. Compare `s.threadListItem.id` with `s.threads.mainThreadId` instead.
- For the composer, attachment and thread list item the compiler says nothing, because their snapshots have every field the store type requires. Fix those annotations by origin even when the build passes.

Components rarely need these names. Let `useAuiState` infer, and annotate only props and helpers.

## Which message type

| Type | Is |
| --- | --- |
| `ThreadMessage` | A complete message as the runtime holds it: `id`, `role`, `createdAt`, `content`, `metadata`, plus `status` for assistant and `attachments` for user messages. A `ChatModelAdapter` receives these, and a history adapter stores them. |
| `MessageState` | A `ThreadMessage` in the store, with `parts`, `composer`, branch and hover fields. |
| `ThreadMessageLike` | A loose input format. `content` may be a string; ids, dates and `status` are optional. For `initialMessages`, `thread.reset()` and `convertMessage`. |
| `AppendMessage` | A new or edited message handed to `onNew` or `onEdit`: a `ThreadMessage` without `id`, with `parentId`, `sourceId` and `runConfig`. |
| `CreateAppendMessage` | What you pass to `aui.thread.append()`: a string, or an object where only `content` is required. |
| `ExportedMessageRepository` | The message tree, `{ headId, messages: [{ message, parentId }] }`. Its `fromArray` and `fromBranchableArray` helpers build one from `ThreadMessageLike`. |

`fromThreadMessageLike(like, fallbackId, fallbackStatus)` turns the loose format into a `ThreadMessage`.

## Parts

`message.content` holds the parts as data. In the store, `message.parts` holds the same parts, each with its own resolved `status`; prefer it in UI code. Narrow by `type`:

```ts title="lib/message-text.ts"
import type { ThreadMessage, ToolCallMessagePart } from "@assistant-ui/react";

export const textOf = (message: ThreadMessage) =>
  message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");

export const openCallsOf = (message: ThreadMessage) =>
  message.role === "assistant"
    ? message.content.filter(
        (part): part is ToolCallMessagePart =>
          part.type === "tool-call" && part.result === undefined,
      )
    : [];
```

| `type` | In | Main fields |
| --- | --- | --- |
| `text` | user, assistant, system | `text` |
| `reasoning` | assistant | `text` |
| `tool-call` | assistant | `toolCallId`, `toolName`, `args`, `argsText`, `result`, `isError`, `artifact`, `approval`, `interrupt`, `messages` |
| `source` | assistant | `sourceType` (`"url"` or `"document"`), `id`, `url`, `title` |
| `file` | user, assistant | `data` (URL or base64), `mimeType`, `filename` |
| `image` | user, assistant | `image` (URL or data URL), `filename` |
| `data` | user, assistant | `name`, `data`. In `ThreadMessageLike`, `{ type: "data-chart", data }` becomes `{ type: "data", name: "chart", data }`. |
| `generative-ui` | assistant | `spec` |

- Text, reasoning, file, image and data parts accept an `id` that keeps a part's identity when parts are reordered.
- `argsText` is the raw JSON the model wrote and is required on a tool call you build as a `ThreadMessage` part. While arguments stream, `args` is a partial parse, so any field may be missing.
- `isPreliminary` marks a `result` that will still change.
- User attachments are in `message.attachments`, not in `content`. Each has its own `content` parts.

## Status

Only assistant messages carry `status`.

| `status.type` | `reason` | Meaning |
| --- | --- | --- |
| `running` | | Still being generated |
| `requires-action` | `tool-calls`, `interrupt` | Waiting for a tool result, an approval or human input |
| `complete` | `stop`, `unknown` | Finished |
| `incomplete` | `cancelled`, `error`, `length`, `content-filter`, `tool-calls`, `other` | Ended early; `error` holds the cause for `error` |

A part's status uses the same `type` values. A text or reasoning part is `running` only while it is the last part of a running message, so an empty part placed after it ends its streaming state.

## Metadata

`metadata.custom` is a `Record<string, unknown>` for your own data, on every role. `metadata.steps`, `metadata.timing` and `metadata.submittedFeedback` belong to assistant messages. `metadata.modality` is `"voice"` for a spoken turn. Messages with `metadata.isOptimistic` are placeholders and should not be stored.

## Attachments

`Attachment` is `PendingAttachment | CompleteAttachment`. A pending one has a `file` and a `status` of `running` with `progress`, `requires-action`, or `incomplete`. A complete one has `status` `{ type: "complete" }` and the `content` parts that reach the model. `type` is `"image"`, `"document"`, `"file"` or any string of your own.
