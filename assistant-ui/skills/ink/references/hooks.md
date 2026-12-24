# Hooks and tools in the terminal

`@assistant-ui/react-ink` exports the same state hooks as the web package. This page covers them briefly, and in detail what differs: tools in a single process, and notifications.

Contents: [State](#state) | [Tools](#tools) | [Approvals and questions](#approvals-and-questions) | [Instructions and data parts](#instructions-and-data-parts) | [Notifications](#notifications) | [What is missing](#what-is-missing)

## State

```tsx
import { useAui, useAuiEvent, useAuiState } from "@assistant-ui/react-ink";
import { Text, useInput } from "ink";

export function ThreadCount() {
  const aui = useAui();
  const count = useAuiState((s) => s.threads.threadIds.length);

  useAuiEvent("composer.attachmentAddError", ({ message }) => {
    console.error(message);
  });
  useInput((input, key) => {
    if (key.ctrl && input === "n") aui.threads.switchToNewThread();
  });

  return <Text dimColor>{count} threads, Ctrl N for a new one</Text>;
}
```

- A selector returns a primitive or a value that is already in the state. A new object or array on every call renders again and again.
- `s.message`, `s.part`, `s.attachment`, `s.queueItem` and `s.threadListItem` exist only inside the matching primitive.
- Every active `useInput` receives every key. The composer does not hide its keys from your handlers, so use Ctrl combinations, or pass `isActive`.

More on state is in [runtime](../../runtime/references/state-hooks.md).

## Tools

A terminal app is one Node process. `defineToolkit` therefore works when it runs: there is no `"use generative"` directive and no build plugin, and `execute` may use the file system.

```tsx title="src/toolkit.tsx"
import { readdir } from "node:fs/promises";
import { defineToolkit } from "@assistant-ui/react-ink";
import { Text } from "ink";
import { z } from "zod";

export default defineToolkit({
  list_files: {
    description: "List the files in a directory.",
    parameters: z.object({ path: z.string() }),
    execute: async ({ path }) => ({ files: await readdir(path) }),
    render: ({ args, result }) => (
      <Text dimColor>
        ls {args.path ?? "..."} {result ? `(${result.files.length})` : ""}
      </Text>
    ),
  },
});
```

```tsx title="src/app.tsx"
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react-ink";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "./thread.js";
import toolkit from "./toolkit.js";

const transport = new AssistantChatTransport({
  api: "https://api.example.com/api/chat",
});

export function App() {
  const runtime = useChatRuntime({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({ tools: Tools({ toolkit }) });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

Whether `execute` runs depends on the runtime:

| Runtime | Toolkit tools |
| --- | --- |
| `useChatRuntime` with `AssistantChatTransport` | The schemas go to the route in the `tools` field, and `execute` runs in the terminal. `sendAutomaticallyWhen` sends the result back. |
| `useChatRuntime` with `DirectChatTransport` | The agent uses only its own tools. The toolkit provides renderers. |
| `useDataStreamRuntime` | As with the AI SDK route. The server must finish with `tool-calls`. |
| `useLocalRuntime` | Your adapter gets them in `context.tools` and has to run them. |

`defineToolkit` sets the type of each entry from its `execute`: a function makes a frontend tool, `humanTool()` a tool that waits for the user, `providerTool(...)` one that the model provider runs, and `stubTool()` one that gets its function later from `useAuiToolOverrides`. It throws for a frontend tool without `render` or `renderText`, and for a human tool without `render`.

To render a tool that runs on the server or in the agent, give the type yourself:

```tsx title="src/toolkit.tsx"
import { defineToolkit, DiffView } from "@assistant-ui/react-ink";

export default defineToolkit({
  apply_patch: {
    type: "backend",
    render: ({ args }: { args: { patch?: string } }) =>
      args.patch ? <DiffView patch={args.patch} maxLines={40} /> : null,
  },
});
```

`render` returns Ink components. A toolkit shared with a web app can share `parameters` and `execute`, but not `render`.

## Approvals and questions

`ToolCallPrimitive.Fallback` draws Allow and Deny for a pending approval. For a question of your own, use a human tool and call `addResult`:

```tsx title="src/ask-toolkit.tsx"
import { useState } from "react";
import { defineToolkit, humanTool, TextInput } from "@assistant-ui/react-ink";
import { Box, Text } from "ink";
import { z } from "zod";

function Question({
  question,
  answer,
}: {
  question: string | undefined;
  answer: (text: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <Box flexDirection="column">
      <Text color="cyan">{question}</Text>
      <TextInput
        value={text}
        onChange={setText}
        submitOnEnter
        onSubmit={answer}
        placeholder="Press Tab, then type your answer"
      />
    </Box>
  );
}

export default defineToolkit({
  ask_user: {
    description: "Ask the user a question and wait for the answer.",
    parameters: z.object({ question: z.string() }),
    execute: humanTool(),
    render: ({ args, result, addResult }) =>
      result === undefined ? (
        <Question
          question={args.question}
          answer={(text) => addResult({ text })}
        />
      ) : (
        <Text dimColor>Answered: {args.question}</Text>
      ),
  },
});
```

`autoFocus` takes the focus only when nothing has it. The composer usually does, so the user has to press Tab. Say so in the interface.

With an AI SDK runtime, the answer to an approval is sent when `sendAutomaticallyWhen` returns true. Use `lastAssistantMessageIsCompleteWithApprovalResponses` from `ai`, or combine both checks:

```ts
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from "ai";

export const sendWhenReady = (options: { messages: UIMessage[] }) =>
  lastAssistantMessageIsCompleteWithToolCalls(options) ||
  lastAssistantMessageIsCompleteWithApprovalResponses(options);
```

## Instructions and data parts

`useAssistantInstructions("...")` adds system instructions while its component is mounted. They reach the backend with runtimes that send them, such as `AssistantChatTransport`, but not a `DirectChatTransport` agent, which has its own.

`useAssistantDataUI({ name, render })` renders a named data part with Ink components.

## Notifications

`useNotification()` tells the user that a long answer is ready while they look at another window. Call it once, inside of the provider.

| Event | When | Default |
| --- | --- | --- |
| `onTaskComplete` | A run ended normally | Bell and OSC 9 notification |
| `onTaskIncomplete` | A run failed or was stopped | Bell |
| `onNeedsInput` | A tool called `human()` and waits, or an approval is open under `useChatRuntime` | Bell |

```tsx
import { useNotification } from "@assistant-ui/react-ink";

export function Notifications() {
  useNotification({
    onTaskComplete: {
      osc: "osc777",
      custom: ({ title }) => console.log(title),
    },
    onTaskIncomplete: false,
  });
  return null;
}
```

- An entry replaces its default, so the example above does not ring the bell.
- `osc` is `true`, `"osc9"`, `"osc99"` or `"osc777"`. Which one works depends on the terminal.
- With `useDataStreamRuntime` and `useLocalRuntime` an open approval does not trigger `onNeedsInput`. Watch the message status and call `ringBell()` yourself.
- `ringBell()` and `sendOSCNotification(title, body?, variant?)` are exported for your own events.

## What is missing

- `externalTool()`: write `type: "backend"` with a `render` instead.
- `useAssistantTransportRuntime`: exported by the web package only.
- Ready-made speech, dictation and voice adapters: the ones in the web package use browser APIs. The types are exported, so you can write your own for Node.
