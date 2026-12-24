# Composer input features

Attachments, quotes, dictation, voice, input history and custom inputs. Submitting and the send button are in [composer](./composer.md); `@` and `/` pickers are in [mentions](./mentions.md).

## Contents

- [Attachments](#attachments)
- [Show rejected files](#show-rejected-files)
- [Quoting selected text](#quoting-selected-text)
- [Dictation](#dictation)
- [Voice session controls](#voice-session-controls)
- [Input history](#input-history)
- [Focus](#focus)
- [A custom input element](#a-custom-input-element)

## Attachments

Files arrive through the picker, a drop on `AttachmentDropzone`, or a paste into the input (`addAttachmentOnPaste`, on by default). All three need an attachment adapter on the runtime; without one, `s.thread.capabilities.attachments` is `false`, the picker button is disabled and the dropzone ignores files. Adapters are covered in [runtime](../../runtime/references/adapters.md).

```tsx title="components/composer-attachments.tsx"
"use client";

import { AttachmentPrimitive, ComposerPrimitive } from "@assistant-ui/react";

export function ComposerAttachments() {
  return (
    <ComposerPrimitive.Attachments>
      {({ attachment }) => (
        <AttachmentPrimitive.Root className="flex items-center gap-2">
          <AttachmentPrimitive.Name />
          {attachment.status.type === "running" && (
            <progress value={attachment.status.progress} max={100} />
          )}
          {attachment.status.type === "incomplete" && (
            <span role="alert">
              {attachment.status.message ?? "Upload failed"}
            </span>
          )}
          <AttachmentPrimitive.Remove aria-label={`Remove ${attachment.name}`}>
            x
          </AttachmentPrimitive.Remove>
        </AttachmentPrimitive.Root>
      )}
    </ComposerPrimitive.Attachments>
  );
}
```

- A pending attachment waits with the status `requires-action`; that is normal, not an error.
- `Name` is bare text. `AttachmentPrimitive.unstable_Thumb` shows the file extension, or your children.
- To preview an image before it is sent, make an object URL from `attachment.file` and revoke it on unmount. The installed `attachment` element does this and adds a lightbox.
- `Remove` works in the composer only. On a sent message it throws `Message attachments cannot be removed`.
- `AddAttachment` filters the picker with the adapter's `accept`; pass `multiple={false}` for one file at a time.
- Sending does not wait for uploads. The message moves to the thread and finishes there ([messages](./messages.md#messages-that-are-still-sending)).

`aui.composer.addAttachment()` also takes `{ name, content, contentType? }` for something that is not a local file, such as a document from your own picker. That works without an adapter; when there is one, its `accept` list still applies to `contentType`.

## Show rejected files

A file whose type the adapter does not accept is dropped without any visible sign. Report it yourself:

```tsx title="components/attachment-errors.tsx"
"use client";

import { useAuiEvent } from "@assistant-ui/react";
import { toast } from "sonner";

export function AttachmentErrors() {
  useAuiEvent("composer.attachmentAddError", ({ reason, message }) => {
    toast.error(
      reason === "not-accepted" ? "That file type is not supported." : message,
    );
  });
  return null;
}
```

Render it once inside the thread. `reason` is `no-adapter`, `not-accepted` or `adapter-error`.

## Quoting selected text

Three pieces: a toolbar over the selection, a preview in the composer, and the quote in the sent message.

```tsx title="components/quoting.tsx"
"use client";

import {
  ComposerPrimitive,
  MessagePrimitive,
  SelectionToolbarPrimitive,
} from "@assistant-ui/react";

/** Inside ThreadPrimitive.Root. */
export function QuoteToolbar() {
  return (
    <SelectionToolbarPrimitive.Root className="bg-background rounded-md border p-1">
      <SelectionToolbarPrimitive.Quote>Quote</SelectionToolbarPrimitive.Quote>
    </SelectionToolbarPrimitive.Root>
  );
}

/** Inside ComposerPrimitive.Root, above the input. */
export function QuotePreview() {
  return (
    <ComposerPrimitive.Quote className="flex gap-2 border-l-2 pl-2 text-sm">
      <ComposerPrimitive.QuoteText className="line-clamp-2 flex-1" />
      <ComposerPrimitive.QuoteDismiss aria-label="Remove quote">
        x
      </ComposerPrimitive.QuoteDismiss>
    </ComposerPrimitive.Quote>
  );
}

/** In the user message, above MessagePrimitive.Parts. */
export function SentQuote() {
  return (
    <MessagePrimitive.Quote>
      {({ text }) => <blockquote>{text}</blockquote>}
    </MessagePrimitive.Quote>
  );
}
```

**The model does not see the quote by itself.** It is stored in `metadata.custom.quote`, not in the message text. With the AI SDK, add it in the route:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { injectQuoteContext } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from "ai";

export async function POST(req: Request) {
  const { messages } = await req.json();

  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(injectQuoteContext(messages)),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

What can be quoted:

- The selection must lie within one message. The toolbar hides when the page scrolls.
- By default any text in the message counts, including tool cards. Put `data-aui-quote-selectable` on the text container to allow only selections inside it, or `data-aui-quote-selectable="false"` on an element to exclude it. On `MessagePrimitive.Root`, the `"false"` form turns quoting off for that message.
- There is one quote at a time; a new one replaces it.
- Text that is still streaming in loses its selection at every update, so quoting works once that text has settled.

From code: `aui.thread.composer().setQuote({ text, messageId })`, or `undefined` to clear.

## Dictation

Dictation turns speech into text in the input. It needs a dictation adapter on the runtime.

```tsx
import { AuiIf, ComposerPrimitive } from "@assistant-ui/react";

export function DictationButtons() {
  return (
    <AuiIf condition={(s) => s.thread.capabilities.dictation}>
      <AuiIf condition={(s) => s.composer.dictation == null}>
        <ComposerPrimitive.Dictate>Dictate</ComposerPrimitive.Dictate>
      </AuiIf>
      <AuiIf condition={(s) => s.composer.dictation != null}>
        <ComposerPrimitive.StopDictation>Stop</ComposerPrimitive.StopDictation>
      </AuiIf>
    </AuiIf>
  );
}
```

`StopDictation` stays mounted and disabled when nothing is recording, so gate it as shown. Interim words already appear in the input; `ComposerPrimitive.DictationTranscript` is for showing them somewhere else. After a session, `s.composer.lastDictationEnd` holds `{ reason, error }`; show a message only for `reason === "error"`, since `"cancelled"` also means that the user sent the message.

## Voice session controls

A realtime voice session is a spoken conversation, separate from dictation. There is no primitive for it; use the hooks:

```tsx
import {
  useAuiState,
  useVoiceControls,
  useVoiceState,
} from "@assistant-ui/react";

export function VoiceButtons() {
  const supported = useAuiState((s) => s.thread.capabilities.voice);
  // Starting also fails while a tool call waits for the user.
  const isBusy = useAuiState(
    (s) =>
      s.thread.isRunning ||
      s.thread.messages.at(-1)?.status?.type === "requires-action",
  );
  const voice = useVoiceState();
  const { connect, disconnect, mute, unmute } = useVoiceControls();

  if (!supported) return null;

  if (!voice || voice.status.type === "ended")
    return (
      <button type="button" disabled={isBusy} onClick={() => connect()}>
        Start voice
      </button>
    );

  return (
    <>
      <button type="button" onClick={voice.isMuted ? unmute : mute}>
        {voice.isMuted ? "Unmute" : "Mute"}
      </button>
      <button type="button" onClick={() => disconnect()}>
        End
      </button>
    </>
  );
}
```

`voice.mode` is `"listening"` or `"speaking"`, `useVoiceVolume()` returns the current level for a meter, and `voice.canSendText` says whether the session takes typed messages. While a session is connected, editing and regenerating are disabled, and a draft with attachments cannot be sent. The adapters are in [runtime](../../runtime/references/voice.md).

## Input history

Arrow Up in an empty input recalls earlier messages, like a shell. Arrow Down returns to the draft.

```tsx
import {
  ComposerPrimitive,
  unstable_useComposerInputHistory,
} from "@assistant-ui/react";

export function InputWithHistory() {
  const history = unstable_useComposerInputHistory();
  return <ComposerPrimitive.Input aria-label="Message" {...history} />;
}
```

The hook returns `onKeyDown`. If you have your own handler, call yours first and `history.onKeyDown(event)` after it. It leaves the arrow keys to an open mention or command picker.

## Focus

`autoFocus` on `ComposerPrimitive.Input` does more than focus on mount: the input also takes focus when a run starts, when the user presses scroll to bottom, and when the thread changes. It leaves focus alone when a run starts while the user is somewhere outside the thread. Turn single cases off with `unstable_focusOnRunStart`, `unstable_focusOnScrollToBottom` and `unstable_focusOnThreadSwitched`, for example for a floating composer on a page people are reading.

## A custom input element

Choose the lightest option that fits:

1. **Another textarea component**: `<ComposerPrimitive.Input asChild><MyTextarea /></ComposerPrimitive.Input>`. It must forward its ref to a `textarea` and spread its props. All behavior stays; auto-sizing goes, because your element replaces the auto-sizing one.
2. **Inline chips for mentions**: `LexicalComposerInput` from `@assistant-ui/react-lexical` ([mentions](./mentions.md#inline-chips)).
3. **Your own editor**: `unstable_useComposerInput()` gives `value`, `setText`, `send`, `canSend` and `isDisabled`, and nothing else. Keys, IME handling, paste, focus and pickers become your job.

```tsx
import { unstable_useComposerInput } from "@assistant-ui/react";

export function OneLineInput() {
  const composer = unstable_useComposerInput();

  return (
    <input
      aria-label="Message"
      value={composer.value}
      disabled={composer.isDisabled}
      onChange={(event) => composer.setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== "Enter") return;
        event.preventDefault();
        if (composer.canSend) composer.send();
      }}
    />
  );
}
```
