# Adapters for a terminal app

Contents: [Threads on disk](#threads-on-disk) | [Reopen a thread](#reopen-a-thread) | [Attachments](#attachments) | [Clipboard](#clipboard)

## Threads on disk

Without an adapter, threads disappear when the process ends. `createFileStorageAdapter` stores the thread list and the messages as JSON files. It works around any runtime, here the AI SDK one:

```tsx title="src/app.tsx"
import { homedir } from "node:os";
import { join } from "node:path";
import {
  AssistantRuntimeProvider,
  createFileStorageAdapter,
  createSimpleTitleAdapter,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react-ink";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import {
  DirectChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import { agent } from "./agent.js";
import { Thread } from "./thread.js";

const threads = createFileStorageAdapter({
  dir: join(homedir(), ".my-agent", "threads"),
  titleGenerator: createSimpleTitleAdapter(),
});
const transport = new DirectChatTransport({ agent });

export function App({ threadId }: { threadId?: string | undefined }) {
  const runtime = useRemoteThreadListRuntime({
    adapter: threads,
    runtimeHook: () =>
      useChatRuntime({
        transport,
        sendAutomaticallyWhen:
          lastAssistantMessageIsCompleteWithApprovalResponses,
      }),
    ...(threadId !== undefined && { threadId }),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

| Option | Meaning |
| --- | --- |
| `dir` | Created on the first write |
| `prefix` | Part of the stored keys, `@assistant-ui:` by default. Set it when two apps share a directory. |
| `titleGenerator` | An object with `generateTitle(messages)`. `createSimpleTitleAdapter()` takes the first user message, cut to 50 characters. Without one, threads have no title. |

- Create the adapter once, outside of the component. Replacing it loads the list again.
- One process per directory. Two running at the same time can lose or bring back threads. For several windows, use one directory per project or a backend.
- The files are plain text. Do not let the model print secrets into a thread, or protect the directory.

For your own backend, implement `RemoteThreadListAdapter`, see [custom-backend](./custom-backend.md#threads-on-a-server).

## Reopen a thread

A new process starts with an empty thread, even when the disk has others. Pass `threadId` to open one, for example from a flag:

```tsx title="src/index.tsx"
import { parseArgs } from "node:util";
import { render } from "ink";
import { App } from "./app.js";

const { values } = parseArgs({ options: { resume: { type: "string" } } });

render(<App threadId={values.resume} />);
```

To let the user pick instead, show the thread list from [primitives](./primitives.md#thread-list). The id that `--resume` takes is `s.threadListItem.remoteId` of the current thread, so print it somewhere, such as on exit.

## Attachments

There is no file picker and no drop target. `ComposerPrimitive.AddAttachment` is only a focusable label without an action. Read the file yourself and hand it to the composer:

```tsx title="src/use-attach.ts"
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { useAui } from "@assistant-ui/react-ink";

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".md": "text/markdown",
  ".json": "application/json",
};

export function useAttach() {
  const aui = useAui();
  return async (path: string) => {
    const type = TYPES[extname(path).toLowerCase()] ?? "text/plain";
    const file = new File([await readFile(path)], basename(path), { type });
    await aui.composer.addAttachment(file);
  };
}
```

Call it from a slash command such as `/attach path`, see [primitives](./primitives.md#slash-commands). The runtime needs an attachment adapter:

```ts title="src/attachments.ts"
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
} from "@assistant-ui/react-ink";

export const attachments = new CompositeAttachmentAdapter([
  new SimpleImageAttachmentAdapter(),
  new SimpleTextAttachmentAdapter(),
]);
```

Pass it as `adapters: { attachments }` to `useLocalRuntime` or `useDataStreamRuntime`. Images are then sent as data URLs, and text files as text inside an `<attachment name="...">` tag. `useChatRuntime` needs no adapter: it sends every file as a `file` part with a data URL.

Show what is attached above the input:

```tsx
import {
  AttachmentPrimitive,
  ComposerPrimitive,
} from "@assistant-ui/react-ink";

const renderAttachment = () => (
  <AttachmentPrimitive.Root gap={1}>
    <AttachmentPrimitive.Thumb color="cyan" />
    <AttachmentPrimitive.Name />
    <AttachmentPrimitive.Status />
  </AttachmentPrimitive.Root>
);

export function ComposerAttachments() {
  return (
    <ComposerPrimitive.Attachments>
      {renderAttachment}
    </ComposerPrimitive.Attachments>
  );
}
```

Until the message is sent, `Status` reads `? pending`. That is the normal state of a ready attachment.

## Clipboard

`ActionBarPrimitive.Copy` is disabled until you pass a function that writes to the system clipboard:

```tsx
import { ActionBarPrimitive } from "@assistant-ui/react-ink";
import clipboard from "clipboardy";
import { Text } from "ink";

export function CopyMessage() {
  return (
    <ActionBarPrimitive.Copy copyToClipboard={(text) => clipboard.write(text)}>
      {({ isCopied, isFocused }) => (
        <Text inverse={isFocused}>{isCopied ? "[Copied]" : "[Copy]"}</Text>
      )}
    </ActionBarPrimitive.Copy>
  );
}
```

Over SSH this writes to the clipboard of the remote machine.
