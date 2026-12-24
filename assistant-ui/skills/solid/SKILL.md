---
name: solid
description: "Builds assistant-ui chat in Solid 2 with `@assistant-ui/solid`: `AuiProvider`, `AuiConfig`, `useAuiState` accessors, unstyled primitives such as `ThreadPrimitiveMessages` and `ComposerPrimitiveInput`, `AISDKChat` and `AISDKThreads` against any server route, Solid tool UIs, server rendering, and external stores through `RuntimeAdapter`. Use for any chat component in a Solid or Vite Solid app, or when a React assistant-ui example has to be rebuilt in Solid. For React apps use `setup` and `primitives`."
license: MIT
---

# Solid

`@assistant-ui/solid` runs the same runtime as `@assistant-ui/react` behind a Solid provider, accessors and unstyled components. It needs Solid 2 (`solid-js` and `@solidjs/web` 2.x). Its API is its own: do not translate React snippets by hand, look the part up here.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## What Solid does not have

Do not port an example that depends on these. Build the feature from Solid components and `useAui()`, or tell the user it is not available.

- Styled components. There is no Solid registry, and the `assistant-ui` CLI neither scaffolds Solid nor installs files for it. You write the markup and the styles.
- Voice, dictation, speech and feedback buttons, mentions and slash commands, quoting, message queue parts, the assistant modal, the selection toolbar, DevTools.
- React hooks: `useChatRuntime`, `useAISDKRuntime`, `useLocalRuntime`, `useExternalStoreRuntime`, `useAssistantInstructions`, `useThreadTokenUsage`.
- React components as tool renderers, `asChild`, `AuiIf`, the `"use generative"` build plugin, and generative UI.

## Vite chat

Create the app with `npm create vite@latest my-chat -- --template solid-ts`, or start from an existing Solid 2 app. Install the runtime, a provider and a small server:

```bash
npm install @assistant-ui/solid @assistant-ui/ai-sdk ai react @ai-sdk/openai hono @hono/node-server
```

`react` is required by `@assistant-ui/ai-sdk`, which runs AI SDK state on React hooks; React renders nothing.

```ts title="server.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import { serve } from "@hono/node-server";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { Hono } from "hono";

const app = new Hono();

app.post("/api/chat", async (c) => {
  const { messages, system, tools } = await c.req.json<{
    messages: UIMessage[];
    system?: string;
    tools?: FrontendTools;
  }>();
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    abortSignal: c.req.raw.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
});

serve({ fetch: app.fetch, port: 3001 });
```

Send `/api` from the Vite dev server to it:

```ts title="vite.config.ts"
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solid()],
  server: { proxy: { "/api": "http://localhost:3001" } },
});
```

Set `OPENAI_API_KEY` in `.env` and run `node --env-file=.env server.ts` (Node 22.18 or newer) next to `npm run dev`. The abort signal stops the model call when the user presses Stop or leaves. Vite's proxy exists only in development, so in production serve both from one origin, and add your own authentication before you deploy the route.

The provider holds the runtime. `AISDKChat()` is one conversation and posts to `/api/chat`; for a sidebar of several, use `AISDKThreads()` and add a [thread list](./references/ui.md#thread-list).

```tsx title="src/App.tsx"
import { AISDKChat } from "@assistant-ui/ai-sdk";
import { AuiConfig, AuiProvider } from "@assistant-ui/solid";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "./Thread";

export default function App() {
  const config = AuiConfig({
    threads: AISDKChat({
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    }),
  });

  return (
    <AuiProvider config={config}>
      <Thread />
    </AuiProvider>
  );
}
```

```tsx title="src/Thread.tsx"
import {
  ComposerPrimitiveCancel,
  ComposerPrimitiveInput,
  ComposerPrimitiveSend,
  ErrorPrimitiveMessage,
  ErrorPrimitiveRoot,
  MessagePrimitiveParts,
  MessagePrimitiveRoot,
  ThreadPrimitiveMessages,
  ThreadPrimitiveScrollToBottom,
  ThreadPrimitiveViewport,
  ThreadPrimitiveViewportFooter,
  useAuiState,
} from "@assistant-ui/solid";
import { Show } from "solid-js";

const Message = () => {
  const role = useAuiState((s) => s.message.role);
  const failed = useAuiState(
    (s) =>
      s.message.status?.type === "incomplete" &&
      s.message.status.reason === "error",
  );

  return (
    <MessagePrimitiveRoot data-role={role()}>
      <strong>{role() === "user" ? "You" : "Assistant"}</strong>
      <MessagePrimitiveParts />
      <Show when={failed()}>
        <ErrorPrimitiveRoot>
          <ErrorPrimitiveMessage />
        </ErrorPrimitiveRoot>
      </Show>
    </MessagePrimitiveRoot>
  );
};

export const Thread = () => {
  const canCancel = useAuiState((s) => s.composer.canCancel);

  return (
    <ThreadPrimitiveViewport style="height: 100dvh; overflow-y: auto">
      <ThreadPrimitiveMessages>
        <Message />
      </ThreadPrimitiveMessages>
      <ThreadPrimitiveViewportFooter style="position: sticky; bottom: 0">
        <ThreadPrimitiveScrollToBottom>
          Jump to latest
        </ThreadPrimitiveScrollToBottom>
        <ComposerPrimitiveInput
          aria-label="Message"
          placeholder="Send a message"
          rows={1}
        />
        <Show
          when={canCancel()}
          fallback={<ComposerPrimitiveSend>Send</ComposerPrimitiveSend>}
        >
          <ComposerPrimitiveCancel>Stop</ComposerPrimitiveCancel>
        </Show>
      </ThreadPrimitiveViewportFooter>
    </ThreadPrimitiveViewport>
  );
};
```

This renders text only. Markdown, reasoning, tool calls, editing and attachments are in [ui](./references/ui.md).

## Reading a React example

| React | Solid |
| --- | --- |
| `<AssistantRuntimeProvider runtime={useChatRuntime()}>` | `<AuiProvider config={config}>` with `AuiConfig({ threads: AISDKThreads() })` |
| `useAuiState(s => ...)` returns the value | Returns an accessor: call it in JSX, a memo or an effect |
| `useAui()`, `useAuiEvent()` | The same |
| `<AuiIf condition={...}>` | `<Show when={accessor()}>` |
| `ThreadPrimitive.Viewport` | `ThreadPrimitiveViewport`, one named export per part |
| `asChild` | Put `class`, `aria-*` and handlers on the primitive; it passes them to its element |
| Render function per message | Children, rendered once per item |
| `components={{ Text, Reasoning }}` | `components={{ text, reasoning, "tool-call" }}`, keyed by part type |
| `ToolCallMessagePartComponent` with spread props | A component with one `tool` prop of type `ToolUIProps` |
| `useAssistantInstructions(text)` | `aui.modelContext.register(...)`; see [tools](./references/tools.md#model-context) |

## Gotchas

- **A value never updates.** You called the accessor in the component body, or destructured `props`. Read `isRunning()` and `props.tool` where they are used.
- **`A parent AuiProvider exists`.** A nested provider must pass `extends={aui}` to inherit or `extends={null}` to isolate.
- **The chat stops after a browser tool ran.** Set `sendAutomaticallyWhen` as above; its default is never.
- **Reasoning, tool calls, files or images show nothing.** Only text renders by default. Pass `components` to `MessagePrimitiveParts`; see [ui](./references/ui.md#message-parts).
- **An empty alert under every message.** `ErrorPrimitiveRoot` always renders its element, so wrap it in `Show`.
- **`Failed to resolve import "react"` or `Cannot find package 'react'`.** The AI SDK runtime needs `react` installed. Only the external store path runs without it; see [run without React](../runtime/references/vue-solid-svelte.md#run-without-react).
- **State changes made while a component renders are lost or throw.** Run actions in handlers or in `onSettled`.

## Server rendering

`AuiProvider` can render on the server: it renders the initial state, runs no effects, and is disposed with the render root. In the browser, hydration matches that state, and the client mounts before the `onSettled` callbacks below it run. Keep provider keys and `streamText` in the server route.

## References

- [ui](./references/ui.md): message parts, Markdown, editing, branches, attachments, suggestions, thread list, scrolling, every export.
- [state](./references/state.md): `useAuiState`, `useAui`, `useAuiEvent`, scopes, live and nested configs.
- [tools](./references/tools.md): Solid tool UIs, human tools and approvals, data parts, model context.
- [What Vue, Solid and Svelte share](../runtime/references/vue-solid-svelte.md): AI SDK options, saving chats yourself, Assistant Cloud, external stores, toolkits, running without React, testing.

## Related skills

- [tools](../tools/SKILL.md): tool kinds, server approvals and MCP, which are framework independent.
- [cloud](../cloud/SKILL.md): projects, auth providers and tokens for `AssistantCloud`.
- [streaming](../streaming/SKILL.md): server stream formats.
