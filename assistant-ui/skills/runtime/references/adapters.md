# Adapters

An adapter adds one capability to a runtime. Pass it under `adapters`, and the matching flag in `s.thread.capabilities` turns on, along with the controls that read it.

## Contents

- [Which runtime takes which adapter](#which-runtime-takes-which-adapter)
- [Attachments](#attachments)
- [History](#history)
- [Feedback](#feedback)
- [Follow-up suggestions](#follow-up-suggestions)
- [Read aloud](#read-aloud)
- [Dictation](#dictation)

## Which runtime takes which adapter

| Key | `useLocalRuntime` | `useChatRuntime` (AI SDK) | `useExternalStoreRuntime` | Without it |
| --- | --- | --- | --- | --- |
| `attachments` | Yes | Yes, with a default that accepts any file and inlines it | Yes | Adding a file fails with `no-adapter` |
| `history` | Yes | Only through a thread list adapter, with `withFormat` | No, load and save through your store | Messages are lost on reload |
| `feedback` | Yes | Yes | Yes | The installed `Thread` hides the thumbs |
| `suggestion` | Yes | Yes | No, pass `suggestions` from your state | No generated follow-ups |
| `speech` | Yes | Yes | Yes | `ActionBarPrimitive.Speak` is disabled |
| `dictation` | Yes | Yes | Yes | The installed `Thread` hides the microphone |
| `voice` | Yes | Yes | Yes | See [voice](./voice.md) |

Create adapters at module scope or in `useMemo`. Framework runtimes differ in detail; the [support matrix](https://www.assistant-ui.com/docs/concepts/adapters) lists them.

## Attachments

The built-in adapters inline the file into the message, which suits small images and text files:

```ts title="lib/inline-attachments.ts"
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
} from "@assistant-ui/react";

export const inlineAttachments = new CompositeAttachmentAdapter([
  new SimpleImageAttachmentAdapter(),
  new SimpleTextAttachmentAdapter(),
]);
```

`CompositeAttachmentAdapter` sends each file to the first adapter whose `accept` matches. One that accepts `"*"` must come last.

For larger files or saved conversations, upload to storage and put a URL in the message:

```ts title="lib/upload-attachments.ts"
import type { AttachmentAdapter } from "@assistant-ui/react";

const uploads = new Map<string, string>();

export const uploadAttachments: AttachmentAdapter = {
  accept: "image/*,application/pdf",

  async *add({ file }) {
    const id = crypto.randomUUID();
    const base = {
      id,
      type: file.type.startsWith("image/") ? "image" : "document",
      name: file.name,
      contentType: file.type,
      file,
    };
    yield {
      ...base,
      status: { type: "running", reason: "uploading", progress: 0 },
    };

    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/upload", { method: "POST", body });
    if (!response.ok) throw new Error("The upload failed");
    const { url } = (await response.json()) as { url: string };
    uploads.set(id, url);

    yield {
      ...base,
      status: { type: "requires-action", reason: "composer-send" },
    };
  },

  async send(attachment) {
    const url = uploads.get(attachment.id)!;
    return {
      ...attachment,
      status: { type: "complete" },
      content: [
        attachment.type === "image"
          ? { type: "image", image: url }
          : {
              type: "file",
              data: url,
              mimeType: attachment.contentType ?? "application/octet-stream",
              filename: attachment.name,
            },
      ],
    };
  },

  async remove(attachment) {
    uploads.delete(attachment.id);
  },
};
```

- `add` runs when a file is picked, `send` when the message goes out, `remove` when the user takes the file out before sending. `add` may also return a single attachment from a plain async function.
- Every yield of one `add` needs the same `id`; others are ignored.
- `requires-action` with `composer-send` means ready. The user can press send while an upload still runs: the message waits for it, and stopping returns the draft.
- What reaches the model is the `content` returned by `send`. The model must be able to open the URL later, so do not store a short-lived signed URL.
- `accept` takes MIME types, `image/*` and extensions such as `.pdf`, separated by commas.
- `CloudFileAttachmentAdapter` stores files in Assistant Cloud. With `cloud` on the runtime it is set up for you.

A failed `addAttachment` rejects and also raises an event, which is the place for a toast:

```tsx title="components/attachment-errors.tsx"
import { useAuiEvent } from "@assistant-ui/react";
import { toast } from "sonner";

const TEXT = {
  "no-adapter": "Files are not supported here.",
  "not-accepted": "This file type is not supported.",
  "adapter-error": "The upload failed.",
};

export function AttachmentErrors() {
  useAuiEvent("composer.attachmentAddError", ({ reason }) => {
    toast.error(TEXT[reason]);
  });
  return null;
}
```

If `send` fails, the message is not sent. The draft comes back with that attachment in status `incomplete`.

Storage providers and the server route are in [custom attachment uploads](https://www.assistant-ui.com/docs/integrations/attachments/custom-adapter).

## History

`ThreadHistoryAdapter` loads and saves the messages of one thread. [local-runtime](./local-runtime.md#save-the-conversation) has a complete one.

| Method | Called |
| --- | --- |
| `load()` | Once when the thread opens. Returns `{ messages, headId? }`. |
| `append(item)` | For each finished message, with its `parentId`. |
| `update(item)` | To rewrite a stored message, for example a reply that waited for an approval. Treat it as an upsert. |
| `delete(items)` | When the user deletes a message. Deleting a missing one must succeed. |
| `resume(options)` | When `load` returned `unstable_resume: true`. Yields the rest of a running reply. |
| `withFormat(format)` | By `useChatRuntime`, which stores AI SDK messages and calls nothing else. Without it, that runtime throws. |

A history adapter for `useChatRuntime` puts the real work in `withFormat`, see [remote adapter](../../thread-list/references/remote-adapter.md#a-complete-adapter). Return it from `unstable_useAdapters` of a thread list adapter, even for a single conversation: passed straight to `useChatRuntime`, it saves messages but never loads them. For `useLocalRuntime` with several threads, do the same.

## Feedback

```ts title="lib/feedback.ts"
import type { FeedbackAdapter } from "@assistant-ui/react";

export const feedback: FeedbackAdapter = {
  submit({ message, type, comment }) {
    void fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: message.id, type, comment }),
    });
  },
};
```

`type` is `"positive"` or `"negative"`. The rating shows at once and `submit` is not awaited, so handle failures inside it. From code: `aui.message.submitFeedback({ type: "negative", comment })`. The current rating is `s.message.metadata.submittedFeedback`.

## Follow-up suggestions

A suggestion adapter proposes the next prompts after each reply.

```ts title="lib/follow-ups.ts"
import { createSuggestionAdapter } from "@assistant-ui/react";

export const followUps = createSuggestionAdapter({
  count: 3,
  complete: async ({ prompt, signal }) => {
    const response = await fetch("/api/follow-ups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      ...(signal && { signal }),
    });
    const { lines } = (await response.json()) as { lines: string[] };
    return lines;
  },
});
```

Pass it as `adapters: { suggestion: followUps }`. `complete` gets a ready prompt built from the last 10 messages and returns one prompt per entry. For your own logic, implement `generate({ messages, signal })`, which returns or yields `{ prompt, title?, label? }[]`. Results are in `s.thread.suggestions` and render through `ThreadPrimitive.Suggestions`. Fixed prompts for an empty chat need no adapter: `AuiConfig({ suggestions: Suggestions([...]) })`.

## Read aloud

`new WebSpeechSynthesisAdapter()` uses the browser's voices. `ActionBarPrimitive.Speak` starts reading, `StopSpeaking` ends it, and `s.message.speech` is set while the message is being read. For another provider, implement `speak(text)`:

```ts title="lib/tts.ts"
import type { SpeechSynthesisAdapter } from "@assistant-ui/react";

export const tts: SpeechSynthesisAdapter = {
  speak(text) {
    const listeners = new Set<() => void>();
    const audio = new Audio();
    const utterance: SpeechSynthesisAdapter.Utterance = {
      status: { type: "starting" },
      cancel: () => {
        audio.pause();
        end("cancelled");
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    const set = (status: SpeechSynthesisAdapter.Status) => {
      if (utterance.status.type === "ended") return;
      utterance.status = status;
      for (const listener of listeners) listener();
    };
    const end = (reason: "finished" | "cancelled" | "error", error?: unknown) =>
      set({ type: "ended", reason, error });

    audio.onended = () => end("finished");
    audio.onerror = () => end("error", audio.error);
    void (async () => {
      const response = await fetch("/api/tts", { method: "POST", body: text });
      if (!response.ok) throw new Error(`TTS failed: ${response.status}`);
      audio.src = URL.createObjectURL(await response.blob());
      if (utterance.status.type === "ended") return;
      await audio.play();
      set({ type: "running" });
    })().catch((error) => end("error", error));

    return utterance;
  },
};
```

The controls stay in the reading state until `status` is `ended` and the listeners were called, so report every way it can stop.

## Dictation

`new WebSpeechDictationAdapter()` writes speech into the composer through the browser's recognition, in Chrome, Edge and Safari. Options are `language`, `continuous` and `interimResults`. The API does not exist during server rendering, so decide on support after hydration:

```tsx title="hooks/use-dictation-adapter.ts"
import { WebSpeechDictationAdapter } from "@assistant-ui/react";
import { useMemo, useSyncExternalStore } from "react";

const never = () => () => {};

export function useDictationAdapter() {
  const supported = useSyncExternalStore(
    never,
    WebSpeechDictationAdapter.isSupported,
    () => false,
  );
  return useMemo(
    () => (supported ? new WebSpeechDictationAdapter() : undefined),
    [supported],
  );
}
```

- `ComposerPrimitive.Dictate` and `ComposerPrimitive.StopDictation` are the controls; `s.composer.dictation` is set while listening.
- `s.composer.lastDictationEnd` says how the last session ended. Its `error.code` is the browser's code, such as `not-allowed` for a blocked microphone.
- For your own provider, implement `listen()`, which returns a session with `status`, `stop()`, `cancel()` and three subscriptions. Results from `onSpeech` with `isFinal: false` are a preview that the next one replaces; others are committed to the input. Set `disableInputDuringDictation` when the provider sends the whole transcript again each time. The [dictation guide](https://www.assistant-ui.com/docs/guides/dictation) has a complete server-side version.
