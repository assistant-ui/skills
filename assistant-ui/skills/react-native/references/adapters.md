# Native adapters

Adapters add platform or storage behavior to a runtime. Both `useChatRuntime` and `useLocalRuntime` take them under `adapters`. The web speech and voice adapters of `@assistant-ui/react` use browser APIs and are not exported from the native package, so speech, dictation and voice need an adapter of your own.

## Contents

- [Images](#images)
- [Documents](#documents)
- [When an attachment adapter is needed](#when-an-attachment-adapter-is-needed)
- [Keep chats on the device](#keep-chats-on-the-device)
- [Assistant Cloud](#assistant-cloud)
- [Speech, dictation, feedback, suggestions](#speech-dictation-feedback-suggestions)

## Images

The kit's `ComposerAddAttachment` already opens `expo-image-picker`, scales images to 2048 pixels on the long edge, encodes them as JPEG and adds them to the composer. It needs no adapter, because it hands the composer a finished attachment. For your own button, do the same:

```tsx title="components/add-image.tsx"
import { ComposerPrimitive, useAui } from "@assistant-ui/react-native";
import * as ImagePicker from "expo-image-picker";
import { Text } from "react-native";

export function AddImage() {
  const aui = useAui();

  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.8,
    });
    if (result.canceled) return;

    for (const asset of result.assets) {
      if (!asset.base64) continue;
      const mimeType = asset.mimeType ?? "image/jpeg";
      await aui.composer.addAttachment({
        type: "image",
        name: asset.fileName ?? "image.jpg",
        contentType: mimeType,
        content: [
          { type: "image", image: `data:${mimeType};base64,${asset.base64}` },
        ],
      });
    }
  };

  return (
    <ComposerPrimitive.AddAttachment onPress={pick}>
      <Text>Add image</Text>
    </ComposerPrimitive.AddAttachment>
  );
}
```

`AddAttachment` runs only your `onPress`. It adds nothing on its own.

## Documents

The kit has no document picker. Read the file when it is picked and add it the same way:

```bash
npx expo install expo-document-picker expo-file-system
```

```tsx title="components/add-document.tsx"
import { ComposerPrimitive, useAui } from "@assistant-ui/react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Text } from "react-native";

export function AddDocument() {
  const aui = useAui();

  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: "application/pdf",
    });
    const asset = result.assets?.[0];
    if (!asset) return;

    const mimeType = asset.mimeType ?? "application/pdf";
    const base64 = await new File(asset.uri).base64();
    await aui.composer.addAttachment({
      type: "document",
      name: asset.name,
      contentType: mimeType,
      content: [
        {
          type: "file",
          filename: asset.name,
          mimeType,
          data: `data:${mimeType};base64,${base64}`,
        },
      ],
    });
  };

  return (
    <ComposerPrimitive.AddAttachment onPress={pick}>
      <Text>Add document</Text>
    </ComposerPrimitive.AddAttachment>
  );
}
```

Place it next to `ComposerAddAttachment` in `thread.aui.tsx`. The model still has to support the file type.

## When an attachment adapter is needed

Implement `AttachmentAdapter` (`accept`, `add`, `remove`, `send`) when the file should be uploaded to storage at send time instead of travelling as base64 in every request. Two rules differ from the web:

- `SimpleImageAttachmentAdapter` and `SimpleTextAttachmentAdapter` read the file with `FileReader`, which needs a real `Blob`. A picker result is a plain object with a `uri`, so read the URI through `expo-file-system` in your adapter's `send`.
- Once an adapter is configured, its `accept` also filters finished attachments. An adapter for `application/pdf` alone rejects the JPEGs of the kit's image button without a message. Combine it with `SimpleImageAttachmentAdapter` in a `CompositeAttachmentAdapter`.

Listen for `composer.attachmentAddError` with `useAuiEvent` to show a rejected file; the kit shows nothing. The [attachments page](https://www.assistant-ui.com/docs/react-native/attachments) has a full PDF adapter.

## Keep chats on the device

By default threads and messages live in memory and are gone after a restart. `createLocalStorageAdapter` keeps the thread list and every thread's messages in any async key-value store:

```bash
npx expo install @react-native-async-storage/async-storage @assistant-ui/core
```

```tsx title="hooks/use-app-runtime.ts"
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { createLocalStorageAdapter } from "@assistant-ui/core/react";
import {
  createSimpleTitleAdapter,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react-native";

const threads = createLocalStorageAdapter({
  storage: AsyncStorage,
  titleGenerator: createSimpleTitleAdapter(),
});

const transport = new AssistantChatTransport({
  api: process.env.EXPO_PUBLIC_CHAT_ENDPOINT_URL || "/api/chat",
});

export function useAppRuntime() {
  return useRemoteThreadListRuntime({
    adapter: threads,
    runtimeHook: function useThreadRuntime() {
      return useChatRuntime({ transport });
    },
  });
}
```

It works with `useLocalRuntime` as the inner hook too. `createSimpleTitleAdapter` titles a thread with its first message. `@assistant-ui/core` has to resolve to the version `@assistant-ui/react-native` uses. AsyncStorage is not encrypted; keep attachments with base64 data out of large histories. For server storage, see [custom-backend](./custom-backend.md#server-owned-threads).

## Assistant Cloud

```tsx title="hooks/use-cloud-runtime.ts"
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { AssistantCloud } from "assistant-cloud";

const cloud = new AssistantCloud({
  baseUrl: process.env.EXPO_PUBLIC_ASSISTANT_BASE_URL!,
  authToken: async () => {
    const response = await fetch("https://app.example.com/api/cloud-token", {
      method: "POST",
    });
    return response.ok ? response.text() : null;
  },
});

export function useCloudRuntime() {
  return useChatRuntime({ cloud });
}
```

Add your `transport` as in the main recipe. Import `AssistantCloud` from `assistant-cloud`; the native package does not re-export it. Prefer `authToken` over `anonymous: true`: an anonymous identity is kept in `localStorage`, which a native app does not have, so users would lose their threads on restart. Token endpoints are in [authorization](../../cloud/references/authorization.md).

## Speech, dictation, feedback, suggestions

| Slot | Contract | Enables |
| --- | --- | --- |
| `feedback` | `{ submit({ message, type, comment }) }` | `ActionBarPrimitive.FeedbackPositive` and `FeedbackNegative` |
| `speech` | `{ speak(text): Utterance }` | `ActionBarPrimitive.Speak` and `StopSpeaking` |
| `dictation` | `{ listen(): Session }` | `aui.composer.startDictation()` and `stopDictation()`; there is no native dictation part |
| `suggestion` | `createSuggestionAdapter({ complete })` | Follow-up prompts in `ThreadPrimitive.Suggestions` |
| `voice` | `{ connect({ abortSignal }) }`, built with `createVoiceSession` | The kit's `VoiceConversation` |

A speech adapter over `expo-speech`:

```ts title="adapters/speech.ts"
import type { SpeechSynthesisAdapter } from "@assistant-ui/react-native";
import * as Speech from "expo-speech";

export const speech: SpeechSynthesisAdapter = {
  speak(text) {
    const listeners = new Set<() => void>();
    const end = (reason: "finished" | "cancelled" | "error") => {
      if (utterance.status.type === "ended") return;
      utterance.status = { type: "ended", reason };
      for (const listener of listeners) listener();
    };
    const utterance: SpeechSynthesisAdapter.Utterance = {
      status: { type: "running" },
      cancel: () => {
        void Speech.stop();
        end("cancelled");
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    Speech.speak(text, {
      onDone: () => end("finished"),
      onStopped: () => end("cancelled"),
      onError: () => end("error"),
    });
    return utterance;
  },
};
```

Pass it as `adapters: { speech }`. The kit's `Thread` shows no speak button; add `ActionBarPrimitive.Speak` to `AssistantActionBar` in `thread.aui.tsx`.
