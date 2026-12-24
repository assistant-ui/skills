# Message features

What to add around the content of a message: editing, versions, timing, sending state and nested conversations. Rendering the content itself is in [message](./message.md).

## Contents

- [Choose the component per message](#choose-the-component-per-message)
- [Editing](#editing)
- [Branches](#branches)
- [Content after the answer completes](#content-after-the-answer-completes)
- [Messages that are still sending](#messages-that-are-still-sending)
- [Timing](#timing)
- [Stalled output](#stalled-output)
- [Nested conversations](#nested-conversations)
- [Voice transcripts](#voice-transcripts)

## Choose the component per message

```tsx
import { ThreadPrimitive } from "@assistant-ui/react";

export function MessageList() {
  return (
    <ThreadPrimitive.Messages>
      {({ message }) => {
        if (message.composer.isEditing) return <EditComposer />;
        if (message.role === "user") return <UserMessage />;
        if (message.role === "assistant") return <AssistantMessage />;
        return null;
      }}
    </ThreadPrimitive.Messages>
  );
}
```

System messages reach this function too, so decide what to do with them. Check `isEditing` before the role, because any message can be edited.

Each component starts with `MessagePrimitive.Root`. It sets `data-message-id`, tracks hover for `autohide` action bars, and takes part in turn anchoring, so a replacement element must keep its ref and props.

## Editing

`ActionBarPrimitive.Edit` opens the message's own edit composer. The message then reports `composer.isEditing`, and the list above swaps in a component built from `ComposerPrimitive` inside `MessagePrimitive.Root`:

```tsx
import { ComposerPrimitive, MessagePrimitive } from "@assistant-ui/react";

export function EditComposer() {
  return (
    <MessagePrimitive.Root>
      <ComposerPrimitive.Root>
        <ComposerPrimitive.Input aria-label="Edit message" autoFocus />
        <ComposerPrimitive.Cancel>Cancel</ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send>Update</ComposerPrimitive.Send>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
}
```

- Sending an edit adds a sibling message and runs again from there. The original and everything after it stay available as the other branch.
- The draft starts with the message's text, attachments and quote. Parts that are not text are kept when it is sent.
- `Edit` is disabled when `s.thread.capabilities.edit` is `false`. With an external store that means no `onEdit`.
- `Edit` stays enabled during a run, but `Send` in the edit composer is disabled until the run ends unless the runtime has a message queue. Hide `Edit` with `hideWhenRunning` on the action bar if that is confusing.
- To open the editor from code, call `aui.composer.beginEdit()` with `useAui()` inside the message.

## Branches

Editing a user message or regenerating an answer creates a version next to the old one. The picker belongs on both roles:

```tsx
import { BranchPickerPrimitive } from "@assistant-ui/react";

export function BranchPicker() {
  return (
    <BranchPickerPrimitive.Root hideWhenSingleBranch>
      <BranchPickerPrimitive.Previous aria-label="Previous version">
        {"<"}
      </BranchPickerPrimitive.Previous>
      <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      <BranchPickerPrimitive.Next aria-label="Next version">
        {">"}
      </BranchPickerPrimitive.Next>
    </BranchPickerPrimitive.Root>
  );
}
```

`Number` and `Count` render bare text and take no props; wrap them in a `span` to style them. `Previous` and `Next` are disabled at the ends, when the runtime cannot switch branches, and during a run unless it reports `switchBranchDuringRun`. From code, call `aui.message.switchToBranch({ position: "next" })` or pass a `branchId`.

With an external store, the buttons stay disabled until the adapter has `setMessages`. See [runtime](../../runtime/SKILL.md).

## Content after the answer completes

`status` exists on assistant messages only, so check the role first:

```tsx
import { AuiIf } from "@assistant-ui/react";

export function WhenAnswered({ children }: { children: React.ReactNode }) {
  return (
    <AuiIf
      condition={(s) =>
        s.message.role === "assistant" && s.message.status?.type === "complete"
      }
    >
      {children}
    </AuiIf>
  );
}
```

`status.type` is `running`, `requires-action` (a tool waits for the user), `complete`, or `incomplete` with a `reason` such as `cancelled` or `error`.

## Messages that are still sending

When attachments need uploading, the sent message appears in the thread at once and carries `message.submission` until the runtime takes it. Dim it, and read `attachment.status` before `attachment.content`:

```tsx
import { MessagePrimitive, useAuiState } from "@assistant-ui/react";

export function UserMessage() {
  const isSending = useAuiState((s) => s.message.submission !== undefined);

  return (
    <MessagePrimitive.Root className={isSending ? "opacity-60" : undefined}>
      <MessagePrimitive.Attachments>
        {({ attachment }) => {
          if (attachment.status.type !== "complete")
            return <p>{attachment.name} (uploading)</p>;
          const image = attachment.content?.find((c) => c.type === "image");
          return image ? (
            <img src={image.image} alt={attachment.name} />
          ) : (
            <p>{attachment.name}</p>
          );
        }}
      </MessagePrimitive.Attachments>
      <MessagePrimitive.Parts />
    </MessagePrimitive.Root>
  );
}
```

If the send fails or the user stops it, the message disappears from the thread and its content returns to the composer. `Edit` is disabled while a message is sending.

## Timing

`useMessageTiming()` returns the stream metrics of an assistant message, or `undefined` when the runtime recorded none:

```tsx
import { useMessageTiming } from "@assistant-ui/react";

export function MessageStats() {
  const timing = useMessageTiming();
  if (!timing?.totalStreamTime) return null;

  return (
    <small>
      {(timing.totalStreamTime / 1000).toFixed(1)}s
      {timing.tokensPerSecond !== undefined &&
        `, ${timing.tokensPerSecond.toFixed(0)} tokens/s`}
    </small>
  );
}
```

`firstTokenTime` and `totalStreamTime` are durations in milliseconds; `streamStartTime` is a timestamp. With `useChatRuntime` the token counts are estimated from the text length, so label them as approximate. `useLocalRuntime` and external stores only have timing when you set `metadata.timing` yourself.

For one tool call, `useToolCallElapsed()` returns its duration in milliseconds and ticks while it runs.

## Stalled output

`unstable_useMessageStallDetection` reports when a running message has not changed for a while, for example during a slow tool call. Like every `unstable_` export, it can change in any release.

```tsx
import { unstable_useMessageStallDetection } from "@assistant-ui/react";

export function StillWorking() {
  const { stalled } = unstable_useMessageStallDetection({ thresholdMs: 4000 });
  return stalled ? <p role="status">Still working</p> : null;
}
```

## Nested conversations

A tool call that ran a sub-agent can carry its conversation in `part.messages`. Inside that tool call's UI, `MessagePartPrimitive.Messages` renders it with the same message components:

```tsx
import { MessagePartPrimitive } from "@assistant-ui/react";

export function SubAgentTranscript() {
  return (
    <MessagePartPrimitive.Messages>
      {({ message }) =>
        message.role === "user" ? <UserMessage /> : <AssistantMessage />
      }
    </MessagePartPrimitive.Messages>
  );
}
```

The nested thread is read-only. `s.thread.tasks` lists every such call in the thread. See [tools](../../tools/SKILL.md) for producing them.

## Voice transcripts

Messages spoken in a realtime voice session have `message.metadata.modality === "voice"`. They cannot be edited, so render them without an edit button and, if you like, in a compact style.
