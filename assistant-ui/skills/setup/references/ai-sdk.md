# AI SDK runtime

`useChatRuntime` from `@assistant-ui/ai-sdk` runs the Vercel AI SDK's `useChat` once per thread and gives it to assistant-ui. The browser posts to a route, the route calls `streamText`, and the answer comes back as a UI message stream. It needs `ai` 7.0.101 or later. For a project on AI SDK 6 or older, see [update](../../update/references/ai-sdk.md).

## Contents

- [Route and page](#route-and-page)
- [What the route receives](#what-the-route-receives)
- [Tools](#tools)
- [Approvals](#approvals)
- [Attachments](#attachments)
- [Generated images](#generated-images)
- [Threads and history](#threads-and-history)
- [Message metadata and token usage](#message-metadata-and-token-usage)
- [Options](#options)
- [useAISDKRuntime](#useaisdkruntime)
- [Gotchas](#gotchas)

## Route and page

```bash
npm install @assistant-ui/react @assistant-ui/ai-sdk ai @ai-sdk/openai zod
```

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";

export const maxDuration = 30;

export async function POST(req: Request) {
  const {
    messages,
    system,
    tools,
  }: { messages: UIMessage[]; system?: string; tools?: FrontendTools } =
    await req.json();

  const aiSDKTools = {
    ...frontendTools(tools ?? {}),
    get_weather: tool({
      description: "Get the current weather in a city.",
      inputSchema: z.object({ city: z.string() }),
      execute: async ({ city }) => ({ city, forecast: "sunny" }),
    }),
  };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: (error) => {
        console.error(error);
        return "The model request failed.";
      },
    }),
  });
}
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: (options) =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

```tsx title="app/page.tsx"
import { Assistant } from "./assistant";

export default function Page() {
  return <Assistant />;
}
```

The runtime posts to `/api/chat`. The thread fills its parent, so the parent needs a height. Before deploying:

- Authenticate the route. Whoever can call it spends your model key.
- Set `TOOL_APPROVAL_SECRET` to a random string of 32 or more characters, for example from `openssl rand -hex 32`, the same on every instance. The posted history can contain an approved call that the model never made, and without the secret `streamText` runs that server tool with the client's input, whether or not the tool asks for approval.

## What the route receives

`AssistantChatTransport`, the default transport, adds to the AI SDK's body what the page has registered with assistant-ui:

| Field | Contents |
| --- | --- |
| `messages` | The whole conversation as `UIMessage[]` |
| `system` | Instructions registered in the page, for example with `useAssistantInstructions`. Pass it as `instructions` |
| `tools` | JSON Schemas of browser tools, for `frontendTools` |
| `id` | The thread's id: the cloud id or your database id when a thread list adapter assigns one |
| `config`, `callSettings` | Model choice and sampling settings registered in the page, such as `config.modelName` from a model picker |
| `metadata` | The run config of this send: `aui.composer.setRunConfig({ custom: { mode: "fast" } })` arrives as `metadata.custom.mode` |
| `trigger`, `messageId` | `submit-message` or `regenerate-message`, and the message it concerns |

All of it comes from the browser, so treat it as untrusted: pick the model from an allowlist, and enforce permissions in server code rather than in the prompt.

Add your own URL, headers or fields on the transport. Functions run on every request:

```tsx title="app/assistant.tsx"
"use client";

import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";

export function useAppRuntime(getToken: () => Promise<string>) {
  return useChatRuntime({
    transport: new AssistantChatTransport({
      api: "https://api.example.com/chat",
      headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
      body: { workspace: "acme" },
    }),
  });
}
```

`body` is merged over the fields above, so a `tools` or `system` key there replaces what the page registered. To send something other than the full history, return a new body from `prepareSendMessagesRequest`. It replaces the default body entirely; spread the one you are given to keep `system` and `tools`:

```ts title="lib/transport.ts"
import { AssistantChatTransport } from "@assistant-ui/ai-sdk";

// The server stores the conversation, so send only the newest message.
export const transport = new AssistantChatTransport({
  prepareSendMessagesRequest: ({ id, messages, body, trigger, messageId }) => ({
    body: { ...body, id, trigger, messageId, message: messages.at(-1) },
  }),
});
```

A plain AI SDK transport, such as `DefaultChatTransport`, also works, but it sends neither `system` nor `tools`.

## Tools

Build the tool set once and pass it to both calls, `convertToModelMessages(messages, { tools })` and `streamText({ tools })`. The first call needs it to apply each tool's `toModelOutput` to results from earlier turns; without it an image result reaches the model as JSON text.

| Tool | Define it | What continues the run |
| --- | --- | --- |
| Runs on your server | In the route with `tool()`, after `...frontendTools(tools)` | `stopWhen: isStepCount(n)` in the route. The default is a single step |
| Runs in the browser, or waits for the user | In a toolkit on the page; its schema is uploaded in `tools` | `sendAutomaticallyWhen` on the runtime. The default never sends |
| Shares one `"use generative"` file between both sides | Import the file in the page and in the route | Both |

Spread `frontendTools` first. A later entry with the same name wins, so in the other order a client could replace a server tool and supply its result.

For a `"use generative"` toolkit, use `AISDKToolkit` instead of `frontendTools`. The compiled page does not upload those schemas, so a route that only reads `tools` never sees them:

```ts title="app/api/chat/tools.ts"
import { AISDKToolkit, type FrontendTools } from "@assistant-ui/ai-sdk";
import toolkit from "../../toolkit";

// Module scope, so MCP connections in the toolkit are reused across requests.
const aiToolkit = new AISDKToolkit({ toolkit });

export const buildTools = (tools: FrontendTools | undefined) =>
  aiToolkit.tools({ frontend: tools ?? {} });
```

Pass `await buildTools(tools)` to both calls. The [tools](../../tools/SKILL.md) skill covers writing the toolkit and its UI.

## Approvals

`toolApproval` on `streamText` holds a server tool until the user decides. The default `Thread` renders Allow and Deny, and the `sendAutomaticallyWhen` above sends the answer back.

```ts title="app/api/chat/run.ts"
import { openai } from "@ai-sdk/openai";
import { convertToModelMessages, streamText, tool, type UIMessage } from "ai";
import { z } from "zod";

const tools = {
  deploy: tool({
    description: "Deploy the current build.",
    inputSchema: z.object({ target: z.enum(["staging", "production"]) }),
    execute: async ({ target }) => ({ deployed: target }),
  }),
};

export async function run(messages: UIMessage[], abortSignal: AbortSignal) {
  return streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages, { tools }),
    tools,
    toolApproval: {
      deploy: ({ target }) =>
        target === "production" ? "user-approval" : "not-applicable",
    },
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal,
  });
}
```

The secret is the one from [Route and page](#route-and-page). It signs each request, so an answer counts only for the exact call the server asked about. If the variable is missing, nothing is signed and nothing warns you, so fail the request in that case. The signature does not stop a replay, so make such tools idempotent by tool call id.

When your backend resumes a paused call through its own endpoint, handle it with `onRespondToToolApproval` on the runtime, and call `respondViaAISDK()` for the tools it does not own. For custom approval UI, options and questions, see [human-in-loop](../../tools/references/human-in-loop.md).

## Attachments

Attachments work without configuration. The built-in adapter accepts every file type and puts the file in the message as a data URL, which reaches the model as a file part. Replace it to restrict types, or to upload large files instead of posting them with every later turn:

```ts title="app/runtime.ts"
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";

const attachments = new CompositeAttachmentAdapter([
  new SimpleImageAttachmentAdapter(),
  new SimpleTextAttachmentAdapter(),
]);

export const useAppRuntime = () =>
  useChatRuntime({ adapters: { attachments } });
```

A custom adapter's `send` returns assistant-ui parts, `{ type: "file", data, mimeType, filename }` or `{ type: "image", image }`, where `data` and `image` may be a URL. The runtime converts them to AI SDK file parts. `speech`, `dictation`, `feedback` and `suggestion` go in the same `adapters` object; see [adapters](../../runtime/references/adapters.md).

## Generated images

A chat model that answers with images needs no extra code: the image arrives as a file part, and `Thread` draws it. Call a separate image model from a tool:

```ts title="app/api/chat/image-tool.ts"
import { openai } from "@ai-sdk/openai";
import { generateImage, tool } from "ai";
import { z } from "zod";
import { saveFile } from "@/lib/storage";

export const generateImageTool = tool({
  description: "Generate an image from a description",
  inputSchema: z.object({ prompt: z.string() }),
  execute: async ({ prompt }, { abortSignal }) => {
    const { image } = await generateImage({
      model: openai.image("gpt-image-2.6-flare"),
      prompt,
      abortSignal,
    });
    return { url: await saveFile(image.uint8Array, image.mediaType) };
  },
});
```

Store the file and return its URL. A data URL in the result would go to the model as text and travel with every later request. Install the `image` element, and draw the call with a toolkit entry of `type: "backend"` and `display: "standalone"`:

```tsx title="components/generated-image.tsx"
import type { ToolCallMessagePartProps } from "@assistant-ui/react";
import { Image } from "@/components/assistant-ui/elements/image";

export function GeneratedImage({
  args,
  result,
}: ToolCallMessagePartProps<{ prompt: string }, { url: string }>) {
  return (
    <Image.Root>
      {result ? (
        <Image.Zoom src={result.url} alt={args.prompt}>
          <Image.Preview src={result.url} alt={args.prompt} />
        </Image.Zoom>
      ) : (
        <Image.Generating />
      )}
    </Image.Root>
  );
}
```

## Threads and history

Without more setup, threads live in memory and disappear on reload. Pick one:

| Store | How |
| --- | --- |
| Assistant Cloud | `useChatRuntime({ cloud })`, see the [cloud](../../cloud/SKILL.md) skill |
| Your database | A `RemoteThreadListAdapter` that also supplies a history adapter, see [remote-adapter](../../thread-list/references/remote-adapter.md) |
| The browser | `createLocalStorageAdapter`, below |

The last two share one shape: `useRemoteThreadListRuntime` owns the list, and `useChatRuntime` runs inside it, once per thread.

```tsx title="app/assistant.tsx"
"use client";

import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { createLocalStorageAdapter } from "@assistant-ui/core/react";
import {
  AssistantRuntimeProvider,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

// Next.js also renders this on the server, where localStorage does not exist.
const store = () => (typeof window === "undefined" ? null : localStorage);

const threads = createLocalStorageAdapter({
  storage: {
    getItem: async (key) => store()?.getItem(key) ?? null,
    setItem: async (key, value) => store()?.setItem(key, value),
    removeItem: async (key) => store()?.removeItem(key),
  },
});

export function Assistant() {
  const runtime = useRemoteThreadListRuntime({
    adapter: threads,
    runtimeHook: function useThreadRuntime() {
      return useChatRuntime();
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="grid h-dvh grid-cols-[240px_1fr]">
        <ThreadList />
        <Thread />
      </div>
    </AssistantRuntimeProvider>
  );
}
```

In this shape, `threadId`, `initialThreadId` and `onThreadIdChange` go to `useRemoteThreadListRuntime`, and everything about one chat (transport, `sendAutomaticallyWhen`, attachments) stays on `useChatRuntime`.

A history adapter for this runtime must implement `withFormat`, because messages are stored as AI SDK `UIMessage` objects; the top-level `load` and `append` are never called, and an adapter without `withFormat` throws. Passing one straight to `useChatRuntime({ adapters: { history } })` saves messages but never loads them on a fresh page: loading waits for a thread with a stored id, which only a thread list adapter provides.

The browser store keeps everything under one key prefix and expects one tab to write at a time. If several people sign in on the same browser, pass a `prefix` per account and remount the chat when the account changes.

`messages: UIMessage[]` starts every thread from fixed messages. Use it only without saved threads: a thread that already holds messages does not load its history. For a greeting, use the `Welcome` slot of `Thread`.

To let a response survive a page reload while it is still streaming, add `resumable` to `AssistantChatTransport` and store the stream on the server; see [resumable](../../streaming/references/resumable.md).

## Message metadata and token usage

What the route returns from `messageMetadata` lands under `metadata.custom` on the message. `useThreadTokenUsage` reads `usage` from there.

```ts title="lib/message-metadata.ts"
import type { TextStreamPart, ToolSet } from "ai";

export const messageMetadata = ({
  part,
}: {
  part: TextStreamPart<ToolSet>;
}) => {
  if (part.type === "finish") return { usage: part.totalUsage };
  if (part.type === "finish-step") return { modelId: part.response.modelId };
  return undefined;
};
```

In the route, pass it on: `toUIMessageStream({ stream: result.stream, messageMetadata })`. On the page:

```tsx title="components/usage.tsx"
"use client";

import { useThreadTokenUsage } from "@assistant-ui/ai-sdk";
import { useAuiState } from "@assistant-ui/react";

export function ThreadUsage() {
  const usage = useThreadTokenUsage();
  return usage ? <span>{usage.totalTokens} tokens</span> : null;
}

// Render inside a message.
export function MessageModel() {
  const modelId = useAuiState((s) => s.message.metadata.custom["modelId"]);
  return typeof modelId === "string" ? <span>{modelId}</span> : null;
}
```

`useThreadTokenUsage` reports the newest assistant message that has usage, which is the size of the last run, not a sum over the thread. `getThreadMessageTokenUsage(message)` reads one message.

When a user quotes part of an answer, the quote travels in message metadata, which the model does not see. Wrap the messages to include it: `convertToModelMessages(injectQuoteContext(messages), { tools })`, with `injectQuoteContext` from `@assistant-ui/ai-sdk`.

## Options

`useChatRuntime` takes the AI SDK chat options (`messages`, `onFinish`, `onError`, `onData`, `throttle` and so on) plus these:

| Option | Use it to |
| --- | --- |
| `transport` | Change the endpoint, headers or body |
| `adapters` | Set `attachments`, `speech`, `dictation`, `feedback`, `history`, `suggestion` |
| `cloud`, `scopeId` | Use Assistant Cloud, and reset state when the signed-in account changes |
| `onThreadIdChange` | Mirror the open thread's stored id into the URL. It reports `undefined` until a new thread has one |
| `sendAutomaticallyWhen` | Continue after browser tools and approvals. One function decides, so combine conditions inside it |
| `joinStrategy: "none"` | Show consecutive assistant messages separately instead of merged |
| `isDisabled`, `isSendDisabled` | Block the composer, or only sending, while something loads |
| `unstable_enableMessageQueue` | Let the user send during a run. A new message goes next; `send({ steer: false })` puts it behind the queue. Render `ComposerPrimitive.Queue` to show it |
| `onRespondToToolApproval` | Answer approvals through your own endpoint |
| `onResume`, `onResumeError` | Reconnect through a custom channel, or report a failed reconnect |
| `messageRepository`, `unstable_onBranchChange` | Seed a stored branch tree once, and save which branch the user picked |

Options that start with `unstable_` can change in any release.

Inside the provider, `useAISDKChat()` returns the current thread's `useChat` helpers, and `useAISDKError()` its last error.

## useAISDKRuntime

`useAISDKRuntime(chat, options)` takes a `useChat` result you own. Use it only when something else creates the chat, such as Cloudflare's `useAgentChat`, or when other components need the same instance. It has no thread list and no `cloud`; it accepts `adapters`, `joinStrategy`, `onResume`, `onRespondToToolApproval`, the queue and branch options, and `cancelPendingToolCallsOnSend`.

```ts title="app/runtime.ts"
import { useChat } from "@ai-sdk/react";
import { AssistantChatTransport, useAISDKRuntime } from "@assistant-ui/ai-sdk";
import { useState } from "react";

export function useAppRuntime() {
  const [transport] = useState(() => new AssistantChatTransport({}));
  const chat = useChat({ transport });
  const runtime = useAISDKRuntime(chat);
  // Lets the transport read the page's instructions and tools.
  transport.setRuntime(runtime);
  return runtime;
}
```

`useChat` uses the plain AI SDK transport by default. Without the two transport lines, the route receives no `system` and no `tools`. This hook needs `@ai-sdk/react` 4 installed next to `ai` 7.

By default, sending a new message cancels tool calls that still wait for the user. Set `cancelPendingToolCallsOnSend: false` to leave them open.

## Gotchas

- **A browser tool runs and the chat stops.** `sendAutomaticallyWhen` is missing on the runtime.
- **A server tool runs and the assistant says nothing.** `stopWhen: isStepCount(n)` is missing in the route.
- **The run goes on past the step limit.** `lastAssistantMessageIsCompleteWithToolCalls` is also true when a server tool ended the last allowed step, so the browser posts again. If the limit protects a budget, enforce it across requests on the server.
- **The model never calls a browser tool.** The route ignores `tools`, a custom `body` overwrote it, or the toolkit is compiled with `"use generative"` and needs `AISDKToolkit`.
- **`frontendTools() expected tools to be an object keyed by tool name.`** Another client called the route without `tools`. Pass `tools ?? {}`.
- **The user only sees "An error occurred."** That is the AI SDK's default for stream errors. Log and map them with `onError` in `toUIMessageStream`.
- **Images returned by a tool reach the model as text.** Pass `{ tools }` to `convertToModelMessages`.
- **The conversation is gone after a reload, although the history adapter saves.** Use it through a thread list adapter, as described above.
- **An unexpected thread list appears from the cloud.** `NEXT_PUBLIC_ASSISTANT_BASE_URL` is set. The runtime then connects to that project anonymously even without a `cloud` option.
