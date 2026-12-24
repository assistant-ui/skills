# Connect a backend

A terminal process has no page origin, so every URL is absolute. Read it from the environment, and send credentials in a header, since there are no browser cookies.

Contents: [AI SDK route](#ai-sdk-route) | [Data stream](#data-stream) | [Your own adapter](#your-own-adapter) | [Threads on a server](#threads-on-a-server) | [Errors and exit](#errors-and-exit)

## AI SDK route

The route is the same one a web app uses, see [setup](../../setup/references/ai-sdk.md). Host it in a server project.

```tsx title="src/app.tsx"
import { AssistantRuntimeProvider } from "@assistant-ui/react-ink";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { getToken } from "./auth.js";
import { Thread } from "./thread.js";

const transport = new AssistantChatTransport({
  api: `${process.env["AGENT_URL"] ?? "http://localhost:3000"}/api/chat`,
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
});

export function App() {
  const runtime = useChatRuntime({ transport });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

Tools of the toolkit run in the terminal, and their results are sent back only with `sendAutomaticallyWhen`. See [hooks](./hooks.md#tools).

## Data stream

For a backend that uses `assistant-stream`, in TypeScript or Python:

```bash
npm install @assistant-ui/react-data-stream
```

```tsx title="src/app.tsx"
import { AssistantRuntimeProvider } from "@assistant-ui/react-ink";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { Thread } from "./thread.js";

export function App() {
  const runtime = useDataStreamRuntime({
    api: "http://localhost:8000/api/chat",
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

It runs toolkit tools, sends approvals back and detects the format from the response headers, which Node can always read. The server side is in [streaming](../../streaming/references/data-stream.md).

## Your own adapter

For any other format, write a `ChatModelAdapter`. `run` yields the whole content so far, not the new piece.

```ts title="src/chat-adapter.ts"
import type { ChatModelAdapter } from "@assistant-ui/react-ink";

export const chatAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }) {
    const response = await fetch("https://api.example.com/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`The backend answered ${response.status}`);
    }

    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      text += decoder.decode(chunk, { stream: true });
      yield { content: [{ type: "text", text }] };
    }
  },
};
```

```tsx title="src/app.tsx"
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
} from "@assistant-ui/react-ink";
import { chatAdapter } from "./chat-adapter.js";
import { Thread } from "./thread.js";

export function App() {
  const runtime = useLocalRuntime(chatAdapter);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

- Pass `abortSignal` on. Without it, Stop ends the display but not the request.
- The runtime does not run tools here. `context.tools` holds them. Your adapter calls `execute` and yields the tool call again with a `result`. If you need more than a simple tool, use one of the runtimes above, or an in-process agent as in [SKILL.md](../SKILL.md).
- An adapter written for the web works unchanged once its URL is absolute.

The full contract is in [runtime](../../runtime/references/local-runtime.md).

## Threads on a server

`useRemoteThreadListRuntime` wraps any of the runtimes above and takes the thread list from your backend:

```tsx title="src/app.tsx"
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react-ink";
import { chatAdapter } from "./chat-adapter.js";
import { threadListAdapter } from "./thread-list-adapter.js";
import { Thread } from "./thread.js";

export function App() {
  const runtime = useRemoteThreadListRuntime({
    adapter: threadListAdapter,
    runtimeHook: () => useLocalRuntime(chatAdapter),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

`threadListAdapter` is a `RemoteThreadListAdapter`, the same object as on the web. The thread list alone does not store messages: the adapter also has to supply a history adapter. Both are in [remote adapter](../../thread-list/references/remote-adapter.md). For Assistant Cloud, use the adapter from `useCloudThreadListAdapter({ cloud })`.

| Need | Use |
| --- | --- |
| Threads can disappear on exit | The runtime alone |
| One user on one machine | `createFileStorageAdapter`, see [adapters](./adapters.md#threads-on-disk) |
| Several machines or users | A `RemoteThreadListAdapter` for your backend |

## Errors and exit

- A failed request marks the assistant message as incomplete. It is visible only if the message renders `ErrorPrimitive`.
- Ctrl C ends the app through Ink. To leave from code, call `exit()` from Ink's `useApp()`. An open request can keep the process alive, so cancel the run first with `aui.thread.cancelRun()`.
