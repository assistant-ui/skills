---
name: vue
description: "Builds assistant-ui chat in Vue 3.5 and Nuxt with `@assistant-ui/vue`: `AuiProvider`, `AuiConfig`, `useAuiState`, the shadcn-vue `thread` and `thread-list`, primitives such as `ThreadPrimitiveMessages`, `AISDKChat` and `AISDKThreads` against a Nitro route, Vue tool UIs, and external stores through `RuntimeAdapter`. Use for any `.vue` chat component, for SSR and `.client.vue` questions, or when a React assistant-ui example has to be rebuilt in Vue. For React apps use `setup` and `primitives`."
license: MIT
---

# Vue and Nuxt

`@assistant-ui/vue` runs the same runtime as `@assistant-ui/react` behind a Vue provider, composables and unstyled components. Styled components install from the assistant-ui registry with shadcn-vue. Its API is its own: do not translate React snippets by hand, look the part up here.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## What Vue does not have

These exist only in React. Do not port an example that depends on them; build the feature from Vue components and `useAui()`, or tell the user it is not available.

- The `assistant-ui` CLI. It has no Vue template, and its `add` command installs React files. Use `npx shadcn-vue@latest add`.
- Every styled element except `thread` and `thread-list` (with the message, Markdown, reasoning and tool fallback files they bring).
- Voice, dictation, speech and feedback buttons, mentions and slash commands, quoting, message queue parts, the assistant modal, the selection toolbar, DevTools.
- React hooks: `useChatRuntime`, `useAISDKRuntime`, `useLocalRuntime`, `useExternalStoreRuntime`, `useAssistantInstructions`, `useThreadTokenUsage`.
- React components as tool renderers, `asChild`, and the `"use generative"` build plugin.

## Nuxt chat

Install the runtime. `react` is required by `@assistant-ui/ai-sdk`, which runs AI SDK state on React hooks; React renders nothing. `@assistant-ui/core` holds `Tools`, `Suggestions` and the attachment adapters.

```bash
npm install @assistant-ui/vue @assistant-ui/ai-sdk @assistant-ui/core ai @ai-sdk/openai react
npm install --save-dev @types/react
```

The app needs Tailwind CSS and shadcn-vue (`npx shadcn-vue@latest init`). Add the registry to `components.json`, keeping its other fields, then install the two items:

```json title="components.json"
{
  "registries": {
    "@assistant-ui": "https://r.assistant-ui.com/vue/{name}.json"
  }
}
```

```bash
npx shadcn-vue@latest add @assistant-ui/thread @assistant-ui/thread-list
```

Create the client in a `.client.vue` file. The suffix is required, because Vue never disposes a component's effects after server rendering, so a provider rendered on the server leaks one runtime per request.

```vue title="app/components/Assistant.client.vue"
<script setup lang="ts">
import { AISDKThreads } from "@assistant-ui/ai-sdk";
import { AuiConfig, AuiProvider } from "@assistant-ui/vue";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import Thread from "~/components/assistant-ui/thread.vue";
import ThreadList from "~/components/assistant-ui/thread-list.vue";

const config = AuiConfig({
  threads: AISDKThreads({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  }),
});
</script>

<template>
  <AuiProvider :config="config">
    <div class="flex h-dvh">
      <aside class="w-64 shrink-0 border-r p-2"><ThreadList /></aside>
      <Thread class="min-w-0 flex-1" />
    </div>
  </AuiProvider>
</template>
```

For one conversation without a list, use `AISDKChat()` in place of `AISDKThreads()` and drop `ThreadList`. Both post to `/api/chat`:

```ts title="server/api/chat.post.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

export default defineEventHandler(async (event) => {
  const abortController = new AbortController();
  event.node.res.on("close", () => {
    if (!event.node.res.writableFinished) abortController.abort();
  });

  const { messages, system, tools } = await readBody<{
    messages: UIMessage[];
    system?: string;
    tools?: FrontendTools;
  }>(event);
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    abortSignal: abortController.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
});
```

Set `OPENAI_API_KEY` in `.env`. The `close` listener stops the model call when the user presses Stop or leaves. Add your own authentication before you deploy the route. Render the component from any page; Nuxt mounts it only in the browser:

```vue title="app/pages/index.vue"
<template>
  <Assistant />
</template>
```

A fresh Nuxt app shows `<NuxtWelcome />` until `app/app.vue` renders `<NuxtPage />`.

## Vue without Nuxt

The same component works in a Vite app: mount it from the root component and drop the `.client` suffix. Files install under `src/components/assistant-ui`. Vite has no server route, so point the transport at your own server and allow the app's origin there:

```ts title="src/assistant-config.ts"
import { AISDKChat, AssistantChatTransport } from "@assistant-ui/ai-sdk";
import { AuiConfig } from "@assistant-ui/vue";

export const createConfig = () =>
  AuiConfig({
    threads: AISDKChat({
      transport: new AssistantChatTransport({
        api: "http://localhost:3001/api/chat",
      }),
    }),
  });
```

## Reading a React example

| React | Vue |
| --- | --- |
| `<AssistantRuntimeProvider runtime={useChatRuntime()}>` | `<AuiProvider :config="AuiConfig({ threads: AISDKThreads() })">`, with the config created in `setup` |
| `useAuiState(s => ...)` returns the value | Returns a computed ref: `.value` in script, plain in the template |
| `useAui()`, `useAuiEvent()` | The same |
| `ThreadPrimitive.Viewport` | `ThreadPrimitiveViewport`, one named export per part |
| `asChild` | Put `class`, `aria-*` and listeners on the primitive; it passes them to its element |
| Render function or `components` prop | Default slot per item, named slots per part type |
| `ToolCallMessagePartComponent` with spread props | A component with one `tool` prop of type `ToolUIProps` |
| `useAssistantInstructions(text)` | `aui.modelContext.register(...)`; see [tools](./references/tools.md#model-context) |

## Gotchas

- **`A parent AuiProvider exists`.** A nested provider must pass `:extends="aui"` to inherit or `:extends="null"` to isolate.
- **The chat stops after a browser tool ran.** Set `sendAutomaticallyWhen` as above; its default is never.
- **A value never updates.** You read `aui.thread.getState()` once in `setup`, or destructured a ref's `.value`. Use `useAuiState`.
- **`Failed to resolve import "react"`.** The AI SDK runtime needs `react` installed. Only the external store path runs without it; see [run without React](../runtime/references/vue-solid-svelte.md#run-without-react).
- **Images, files or sources show nothing.** The installed `message.vue` has slots for text, reasoning and tool calls only. See [ui](./references/ui.md#render-other-part-types).
- **`ErrorPrimitiveRoot` leaves an empty alert.** It always renders its element, and Vue has no `MessagePrimitive.Error` to hide it, so wrap it in `AuiIf`.

## References

- [ui](./references/ui.md): the registry files and theme, building with primitives, editing, branches, attachments, Markdown, thread list.
- [state](./references/state.md): `useAuiState`, `useAui`, `useAuiEvent`, scopes, live and nested configs.
- [tools](./references/tools.md): Vue tool UIs, human tools and approvals, data parts, generative UI, model context.
- [nuxt](./references/nuxt.md): saved chats, Assistant Cloud, what may run on the server.
- [What Vue, Solid and Svelte share](../runtime/references/vue-solid-svelte.md): AI SDK options, saving chats yourself, external stores, toolkits, running without React, testing.

## Related skills

- [tools](../tools/SKILL.md): tool kinds, server approvals and MCP, which are framework independent.
- [cloud](../cloud/SKILL.md): projects, auth providers and tokens for `AssistantCloud`.
- [streaming](../streaming/SKILL.md): server stream formats.
