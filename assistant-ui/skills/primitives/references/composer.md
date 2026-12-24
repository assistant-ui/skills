# Composer

`ComposerPrimitive.Root` is a `form`, `Input` an auto-sizing `textarea`, and `Send` and `Cancel` are buttons. Under a thread they write new messages; inside a message they edit that message ([messages](./messages.md#editing)).

## Contents

- [Submitting](#submitting)
- [When sending is allowed](#when-sending-is-allowed)
- [Blocking or changing a send](#blocking-or-changing-a-send)
- [Message queue](#message-queue)
- [Resume an interrupted run](#resume-an-interrupted-run)
- [Compact layout](#compact-layout)
- [Driving the composer from code](#driving-the-composer-from-code)

Attachments, quoting, dictation and custom inputs are in [composer-input](./composer-input.md).

## Submitting

| `submitMode` | Enter | Ctrl or Cmd + Enter | Shift + Enter |
| --- | --- | --- | --- |
| `"enter"` (default) | sends | sends | new line |
| `"ctrlEnter"` | new line | sends | new line |
| `"none"` | new line | not handled | new line |

Enter that confirms an IME composition never sends. On phones, `unstable_insertNewlineOnTouchEnter` makes Enter insert a new line on touch-only devices and leaves the desktop unchanged.

Escape in the input cancels: it ends an edit, and in the main composer it stops the run. Pass `cancelOnEscape={false}` when a surrounding dialog should get the key instead.

## When sending is allowed

`s.composer.canSend` is `true` when the draft has text or an attachment, the thread is not disabled, `s.thread.isSendDisabled` is not set, and no earlier send is still preparing its attachments. `ComposerPrimitive.Send` also blocks during a run unless the runtime has a queue. A quote alone does not make the composer sendable.

To let people type while something loads, set `isSendDisabled` on the runtime instead of disabling the input. `useChatRuntime` and `useExternalStoreRuntime` take it; `useLocalRuntime` does not. `isDisabled` blocks typing, attaching and editing too.

Choose the button like this. During a voice session `Send` stays, because the session can take typed text:

```tsx
import {
  type AssistantState,
  AuiIf,
  ComposerPrimitive,
} from "@assistant-ui/react";

const showsStop = (s: AssistantState) =>
  s.composer.canCancel &&
  (s.thread.voice === undefined || s.composer.submission !== undefined);

export function SendOrStop() {
  return (
    <>
      <AuiIf condition={(s) => !showsStop(s)}>
        <ComposerPrimitive.Send>Send</ComposerPrimitive.Send>
      </AuiIf>
      <AuiIf condition={showsStop}>
        <ComposerPrimitive.Cancel>Stop</ComposerPrimitive.Cancel>
      </AuiIf>
    </>
  );
}
```

## Blocking or changing a send

`ComposerPrimitive.Send` is a `type="button"` that sends directly. A handler on `ComposerPrimitive.Root`'s `onSubmit` therefore runs for the Enter key and not for a click on `Send`. To check every send, use a real submit button in its place, so both paths go through the form, and call `preventDefault()` to stop one:

```tsx title="components/checked-composer.tsx"
"use client";

import { ComposerPrimitive, useAuiState } from "@assistant-ui/react";

export function CheckedComposer() {
  const canSend = useAuiState(
    (s) =>
      s.composer.canSend &&
      (!s.thread.isRunning || s.thread.capabilities.queue),
  );

  return (
    <ComposerPrimitive.Root
      onSubmit={(event) => {
        if (!acceptedTerms()) event.preventDefault();
      }}
    >
      <ComposerPrimitive.Input aria-label="Message" rows={1} />
      <button type="submit" disabled={!canSend}>
        Send
      </button>
    </ComposerPrimitive.Root>
  );
}
```

The steer shortcut, `LexicalComposerInput` and suggestions call the send action directly and skip the form. For a rule that must hold everywhere, use `isSendDisabled` or enforce it on the server.

To pass options along with the next messages, such as a model id, call `aui.composer.setRunConfig({ custom: { model } })`. It stays set across sends.

To observe sends, subscribe to the event. It fires for every path, including suggestions and `thread.append`:

```tsx
import { useAuiEvent } from "@assistant-ui/react";

export function SendAnalytics() {
  useAuiEvent("composer.send", ({ threadId, chars, attachments }) => {
    track("message_sent", { threadId, chars, attachments });
  });
  return null;
}
```

## Message queue

By default nobody can send during a run. With a queue, messages sent then wait in `s.composer.queue` and go out when the run settles. Turn it on with `unstable_enableMessageQueue: true` in `useChatRuntime`, `useLocalRuntime`, `useLangGraphRuntime` or `useAgUiRuntime`, or give an external store a `queue` adapter. `s.thread.capabilities.queue` then becomes `true`.

Show the waiting messages, and keep `Send` visible next to `Stop`:

```tsx title="components/queueing-composer.tsx"
"use client";

import {
  AuiIf,
  ComposerPrimitive,
  QueueItemPrimitive,
} from "@assistant-ui/react";

export function QueueingComposer() {
  return (
    <ComposerPrimitive.Root>
      <ComposerPrimitive.Queue>
        {() => (
          <div className="flex gap-2 text-sm">
            <QueueItemPrimitive.Text className="flex-1 truncate" />
            <QueueItemPrimitive.Steer>Send next</QueueItemPrimitive.Steer>
            <QueueItemPrimitive.Remove aria-label="Remove from queue">
              x
            </QueueItemPrimitive.Remove>
          </div>
        )}
      </ComposerPrimitive.Queue>
      <ComposerPrimitive.Input aria-label="Message" rows={1} />
      <ComposerPrimitive.Send>Send</ComposerPrimitive.Send>
      <AuiIf condition={(s) => s.composer.canCancel}>
        <ComposerPrimitive.Cancel>Stop</ComposerPrimitive.Cancel>
      </AuiIf>
    </ComposerPrimitive.Root>
  );
}
```

There are two lanes. Steered messages run before queued ones, and a message sent during a run is steered by default. Pass `aui.composer.send({ steer: false })` to put it behind the others. Ctrl or Cmd + Shift + Enter always steers. In the runtimes above, steering waits for the current run and goes next; a queue you build with `createMessageQueue({ run, cancel })` interrupts the run instead.

Pressing Stop pauses the queue: the waiting messages stay listed and go out after the next send. `useLocalRuntime` is the exception and drops them.

## Resume an interrupted run

`ComposerPrimitive.Resume` reconnects to a run that your backend can continue from a checkpoint. It works when the runtime sets `canResume: true` and handles `onResume`; providing `onResume` alone does not enable it. It is disabled while the draft has text, so show it only when the composer is empty:

```tsx
import {
  type AssistantState,
  AuiIf,
  ComposerPrimitive,
} from "@assistant-ui/react";

export const showsResume = (s: AssistantState) =>
  !!s.thread.canResume && s.composer.type === "thread" && s.composer.isEmpty;

export function ResumeButton() {
  return (
    <AuiIf condition={showsResume}>
      <ComposerPrimitive.Resume>Resume</ComposerPrimitive.Resume>
    </AuiIf>
  );
}
```

Put it next to `Send`, and add `!showsResume(s)` to the condition of `Send` so that only one of them shows.

The server side is in [streaming](../../streaming/references/resumable.md). For an answer that never started because the tab closed, use `ThreadPrimitive.Resume` ([thread](./thread.md#interrupted-runs)).

## Compact layout

With `compact`, `ComposerPrimitive.Root` gets a `data-compact` attribute while the input fits on one line and there are no attachments, quote, queue items or dictation. Style it, for example `data-compact:flex-row`; the prop changes no layout itself. After the text wraps, the composer stays expanded until the input is cleared, so it does not flicker at the wrap point.

Clicking empty space inside the form focuses the input. A child that needs its own mouse handling can stop `mousedown` from propagating.

## Driving the composer from code

`useAui()` gives the actions. They act on the nearest composer, which inside a message is the edit composer; `aui.thread.composer()` is always the main one.

```tsx
import { useAui } from "@assistant-ui/react";

export function ExplainButton({ code }: { code: string }) {
  const aui = useAui();

  return (
    <button
      type="button"
      onClick={() => {
        const composer = aui.thread.composer();
        composer.setText(`Explain this code:\n\n${code}`);
        composer.send();
      }}
    >
      Explain
    </button>
  );
}
```

`send()` does nothing when `canSend` is `false`. To send without touching the user's draft, call `aui.thread.append("Explain this code")`. Other actions: `setText`, `addAttachment`, `clearAttachments`, `setQuote`, `setRunConfig`, `reset`, `cancel`, `startDictation`, `stopDictation`.
