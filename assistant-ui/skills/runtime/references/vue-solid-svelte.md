# What Vue, Solid and Svelte share

The three packages put different syntax on one client. Everything in this file is plain TypeScript and works the same in each. Components, state readers and tool UIs are in the skill of the framework: [vue](../../vue/SKILL.md), [solid](../../solid/SKILL.md), [svelte](../../svelte/SKILL.md).

The app passes one `AuiConfig({ ... })` to its provider. Each key is a scope:

| Key | Value | Import from |
| --- | --- | --- |
| `threads` | The runtime, below | |
| `tools` | `Tools({ toolkit })` | `@assistant-ui/core/react` |
| `suggestions` | `Suggestions(["...", { title, label, prompt }])` | `@assistant-ui/core/store` |

`AuiConfig` comes from the framework's package. Add `@assistant-ui/core` to the app when you import from it. The `/react` in one path is only a name; no React component runs.

## Contents

- [Pick the runtime](#pick-the-runtime)
- [AI SDK options](#ai-sdk-options)
- [Save chats in your own database](#save-chats-in-your-own-database)
- [Assistant Cloud](#assistant-cloud)
- [Limit attachments](#limit-attachments)
- [External store](#external-store)
- [Run without React](#run-without-react)
- [Toolkits](#toolkits)
- [Model context](#model-context)
- [Test without a component](#test-without-a-component)

## Pick the runtime

| You have | Use |
| --- | --- |
| An AI SDK route, one conversation | `AISDKChat()` |
| An AI SDK route, several conversations | `AISDKThreads()`; in memory until you add `cloud` |
| Chats that must survive a reload, without your own storage | `AISDKThreads({ cloud })` |
| Your own database | `AISDKChat({ id, messages })`, one per saved chat |
| Another protocol, or messages already in a store | `RuntimeAdapter` over an [external store](#external-store) |

React hooks such as `useChatRuntime` and `useLocalRuntime` do not work here, and neither do the adapters built on them (LangGraph, AG-UI, A2A and the rest). Reach such a backend through a route that returns an AI SDK stream, or through an external store.

## AI SDK options

Both functions come from `@assistant-ui/ai-sdk` and post to `/api/chat`. They take the AI SDK chat options (`transport`, `sendAutomaticallyWhen`, `onError`, `onData`, `onToolCall`, `generateId`) and `adapters`, `suggestions`, `isDisabled`, `isSendDisabled`, `onResumeToolCall`.

```ts title="transport.ts"
import { AssistantChatTransport } from "@assistant-ui/ai-sdk";

export const transport = new AssistantChatTransport({
  api: "https://api.example.com/chat",
  headers: () => ({ "x-locale": navigator.language }),
  body: { product: "docs" },
});
```

- The transport sends `id`, `messages`, `trigger`, `messageId` and `metadata`, plus `system`, `tools`, `callSettings` and `config` from model context. A key in `body` overrides the model context field of the same name.
- `sendAutomaticallyWhen` decides whether a tool result or an approval starts the next request. The default is never. Combine `lastAssistantMessageIsCompleteWithToolCalls` and `lastAssistantMessageIsCompleteWithApprovalResponses` from `ai` with `||`.
- An error in the stream marks the message incomplete with reason `"error"`. The browser gets only `An error occurred.` unless the route passes `onError` to `toUIMessageStream`.
- `AISDKThreads` clones an `AssistantChatTransport` for each thread. Another transport instance is shared.
- `getThreadMessageTokenUsage(message)` is a plain function for showing token counts.

## Save chats in your own database

Load the messages before you render the chat and pass them as `AISDKChat({ id, messages })`. The chat reads both once, so a different chat needs a new provider: key the component by the chat id (`:key` in Vue, `<Show keyed>` in Solid, `{#key}` in Svelte). The sidebar of saved chats is then an ordinary list of links.

In the route, `id` from the body is that chat id. Save the finished conversation from the stream:

```ts title="chat-stream.ts"
import {
  createUIMessageStreamResponse,
  generateId,
  toUIMessageStream,
  type StreamTextResult,
  type UIMessage,
} from "ai";

export const respondAndSave = (
  result: StreamTextResult<any, any, any>,
  messages: UIMessage[],
  save: (messages: UIMessage[]) => Promise<void>,
) =>
  createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      generateMessageId: generateId,
      onEnd: ({ messages }) => save(messages),
    }),
  });
```

Without `generateMessageId` the saved answer has an empty id. Check that the signed-in user owns the chat before you load or save it.

## Assistant Cloud

Install `assistant-cloud`, create the client once at module scope, and pass `AISDKThreads({ cloud })`:

```ts title="cloud.ts"
import { AssistantCloud } from "assistant-cloud";

export const createCloud = (baseUrl: string) =>
  new AssistantCloud({
    baseUrl,
    authToken: async () => {
      const response = await fetch("/api/assistant-ui-token", {
        method: "POST",
      });
      return response.ok ? response.text() : null;
    },
  });
```

The cloud stores threads, messages, generated titles and attachments, and pages the list 20 threads at a time. For a public demo pass `anonymous: true` instead of `authToken`. `threadId` with `onThreadIdChange` keeps the open thread in the URL; both work only with `cloud`. [Authorization](../../cloud/references/authorization.md) covers the token endpoint.

## Limit attachments

The AI SDK runtime accepts every file type and sends it as a data URL. An adapter narrows that:

```ts title="attachments.ts"
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
} from "@assistant-ui/core";

// AISDKChat({ adapters: { attachments } })
export const attachments = new CompositeAttachmentAdapter([
  new SimpleImageAttachmentAdapter(),
  new SimpleTextAttachmentAdapter(),
]);
```

## External store

Use this for a backend with its own protocol, or when your code already holds the messages. An adapter describes the current snapshot, and `setAdapter` publishes a new one whenever your state changes. This runtime streams plain text:

```ts title="chat-runtime.ts"
import type {
  AppendMessage,
  ExternalStoreAdapter,
  ThreadMessageLike,
} from "@assistant-ui/core";
import {
  AssistantRuntimeImpl,
  ExternalStoreRuntimeCore,
} from "@assistant-ui/core/internal";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: string;
};

type ChatState = { messages: readonly ChatMessage[]; isRunning: boolean };

const convertMessage = (message: ChatMessage): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  content: [{ type: "text", text: message.text }],
  ...(message.error !== undefined && {
    status: { type: "incomplete", reason: "error", error: message.error },
  }),
});

const textOf = (message: AppendMessage) =>
  message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");

export function createChatRuntime(endpoint: string) {
  let state: ChatState = { messages: [], isRunning: false };
  let controller: AbortController | undefined;

  const upTo = (id: string | null) =>
    state.messages.slice(
      0,
      state.messages.findIndex((message) => message.id === id) + 1,
    );

  const run = async (history: readonly ChatMessage[]) => {
    const { signal } = (controller = new AbortController());
    const id = crypto.randomUUID();
    const show = (reply: { text: string; error?: string }) =>
      publish({ messages: [...history, { id, role: "assistant", ...reply }] });

    let text = "";
    publish({ messages: history, isRunning: true });
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`Request failed (${response.status})`);
      }
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        text += value;
        show({ text });
      }
    } catch (error) {
      if (!signal.aborted) show({ text, error: String(error) });
    } finally {
      if (controller.signal === signal) publish({ isRunning: false });
    }
  };

  const send = (message: AppendMessage) =>
    run([
      ...upTo(message.parentId),
      { id: crypto.randomUUID(), role: "user", text: textOf(message) },
    ]);

  const adapter = (): ExternalStoreAdapter<ChatMessage> => ({
    ...state,
    convertMessage,
    setMessages: (messages) => publish({ messages }),
    onNew: send,
    onEdit: send,
    onReload: (parentId) => run(upTo(parentId)),
    onCancel: async () => controller?.abort(),
  });

  const core = new ExternalStoreRuntimeCore(adapter());
  const publish = (next: Partial<ChatState>) => {
    state = { ...state, ...next };
    core.setAdapter(adapter());
  };
  return new AssistantRuntimeImpl(core);
}
```

Mount it with `threads: RuntimeAdapter(createChatRuntime("/api/plain-chat"))`, where `RuntimeAdapter` comes from `@assistant-ui/core/store`. Create the runtime once per provider.

- Each callback turns on its control: without `onEdit` the edit button is disabled, and so on. `setMessages` enables branch switching.
- Publish new messages and `isRunning: true` in one step, as `run` does. In two steps, a regenerated answer replaces the old one instead of becoming a branch.
- Keep message ids stable, and replace changed message objects instead of mutating them: the runtime converts a message once per object.
- For several threads, add `adapters.threadList` with `threadId`, `threads`, `onSwitchToThread` and `onSwitchToNewThread`, and publish the selected thread's messages. The [`with-solid`](https://github.com/assistant-ui/assistant-ui/blob/main/examples/with-solid/src/runtime.ts) example has a complete one.
- `@assistant-ui/core/internal` can change in any release, so pin the assistant-ui versions.

## Run without React

The AI SDK runtime needs the real `react`. The external store path does not: install `@assistant-ui/core` and `@assistant-ui/tap`, and alias `react` for the shared code that imports it. Keep the framework's Vite plugin and add:

```ts title="vite.config.ts"
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: { react: "@assistant-ui/tap/standalone-shim" },
    // Only when the app renders on the server.
    noExternal: [/^@assistant-ui\//],
  },
});
```

Without `noExternal`, the server loads the packages through Node.js, which ignores the alias, and the page fails with `Cannot find package 'react'`. Never add the alias to an app that uses `@assistant-ui/ai-sdk`.

## Toolkits

Tool kinds, server wiring and approvals are the same as in React; see [tools](../../tools/SKILL.md). No build plugin compiles `"use generative"` here, so write a plain object with an explicit `type`:

| `type` | Runs | Needs |
| --- | --- | --- |
| `"backend"` | In your server route | Only `render` or `renderText` here; the tool itself lives in the route |
| `"frontend"` | In the browser | `description`, `parameters`, `execute`, and `render` or `renderText` |
| `"human"` | When the user answers in the tool UI | `description`, `parameters`, `render` |

```ts title="toolkit.ts"
import { defineToolkit } from "@assistant-ui/core/react";
import { z } from "zod";

export const toolkit = defineToolkit({
  get_time_zone: {
    type: "frontend",
    description: "Get the user's time zone.",
    parameters: z.object({}),
    execute: async () => ({
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
    renderText: { running: "Reading time zone", complete: "Time zone ready" },
  },
});
```

`render` is typed as a React component, so a Vue or Solid component needs a cast through `unknown`. A real React component compiles there and fails when it renders. Svelte ignores `render` and `renderText` and draws tool calls from the message parts.

The browser uploads the schemas of frontend and human tools with each request. The route turns them into AI SDK tools and adds its own; pass the result to both `convertToModelMessages` and `streamText`:

```ts title="server-tools.ts"
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import { tool } from "ai";
import { z } from "zod";

export const buildTools = (uploaded: FrontendTools = {}) => ({
  ...frontendTools(uploaded),
  weather: tool({
    description: "Get the current weather for a city",
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }) => ({ city, temperature: 21 }),
  }),
});
```

A tool call has the same fields everywhere: `toolName`, `toolCallId`, `args`, `argsText`, `result`, `isError`, `status`, `approval`, `interrupt`, `artifact`. `args` streams in, so every field can be missing while `status.type` is `"running"`. An approval is open while `approval` is set and its `approved` and `resolution` are both `undefined`. When `approval.options` is set, offer only those and answer with `{ optionId }`.

## Model context

A provider registered with `aui.modelContext.register({ getModelContext })` adds system text, tools or call settings to each request until you call the function it returns. That replaces React's `useAssistantInstructions`. Register from an effect that reads the text, and return the unregister function from it; each framework's tools reference has the three lines.

The text arrives as `system` in the request body, so the route has to pass it on as `instructions`. Several providers combine: their texts join in order of descending `priority`, and two different tools with the same name at the same priority throw. `aui.thread.getModelContext()` returns the merged result for debugging.

## Test without a component

`createAssistantClient` builds the same client for a unit test or a plugin. Hold a subscription while you use it, and destroy it afterwards:

```ts title="suggestions.test.ts"
import { Suggestions } from "@assistant-ui/core/store";
// Or from @assistant-ui/solid, or @assistant-ui/svelte.
import { AuiConfig, createAssistantClient } from "@assistant-ui/vue";
import { expect, it } from "vitest";

it("exposes the configured prompts", () => {
  const handle = createAssistantClient(
    AuiConfig({ suggestions: Suggestions(["What can you do?"]) }),
  );
  const release = handle.subscribe(() => {});

  const { suggestions } = handle.getClient().suggestions.getState();
  expect(suggestions[0]?.prompt).toBe("What can you do?");

  release();
  handle.destroy();
});
```

Call `getClient()` again after the config's keys change, because the client object can be replaced.
