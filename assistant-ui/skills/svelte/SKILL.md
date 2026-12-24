---
name: svelte
description: "Builds assistant-ui chat in Svelte 5 and SvelteKit with `@assistant-ui/svelte`: `provideAui`, `AuiConfig`, `useAuiState` with `.current`, builders such as `threadMessages`, `messageParts` and `composerInput` that spread onto your own elements, `AISDKChat` and `AISDKThreads` against a `+server.ts` route, tool calls and approvals, and external stores through `RuntimeAdapter`. Use for any `.svelte` chat component, or when a React assistant-ui example has to be rebuilt in Svelte. For React apps use `setup` and `primitives`."
license: MIT
---

# Svelte and SvelteKit

`@assistant-ui/svelte` runs the same runtime as `@assistant-ui/react` behind a provider function, reactive readers and builders. A builder returns the props of one control, and you spread them onto your own element. It needs Svelte 5.29 or newer. Its API is its own: do not translate React snippets by hand, look the part up here.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## What Svelte does not have

Do not port an example that depends on these. Build the feature from your own markup and `useAui()`, or tell the user it is not available.

- Styled components. There is no Svelte registry, and the `assistant-ui` CLI neither scaffolds Svelte nor installs files for it. You write the markup and the styles.
- Components of any kind: the package exports functions only. Attachments, errors, and archiving or deleting threads have no builder, but [their state and actions](./references/ui.md#without-a-builder) are there.
- Registered renderers. `render` in a toolkit and `DataRenderers` draw nothing; branch on the part type instead.
- Voice, dictation, speech and feedback buttons, mentions and slash commands, quoting, message queue parts, the assistant modal, the selection toolbar, DevTools, generative UI.
- React hooks: `useChatRuntime`, `useAISDKRuntime`, `useLocalRuntime`, `useExternalStoreRuntime`, `useAssistantInstructions`, `useThreadTokenUsage`.

## SvelteKit chat

```bash
npm install @assistant-ui/svelte @assistant-ui/ai-sdk ai react @ai-sdk/openai
```

`react` is required by `@assistant-ui/ai-sdk`, which runs AI SDK state on React hooks; React renders nothing.

```ts title="src/routes/api/chat/+server.ts"
import { createOpenAI } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import type { RequestHandler } from "@sveltejs/kit";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { OPENAI_API_KEY } from "$app/env/private";

export const POST: RequestHandler = async ({ request }) => {
  const { messages, system, tools } = (await request.json()) as {
    messages: UIMessage[];
    system?: string;
    tools?: FrontendTools;
  };
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

  const openai = createOpenAI({ apiKey: OPENAI_API_KEY });
  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    abortSignal: request.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
};
```

Set `OPENAI_API_KEY` in `.env`. SvelteKit 3 reads only variables that `src/env.ts` declares; in SvelteKit 2, drop that file and import the key from `$env/static/private`:

```ts title="src/env.ts"
import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({
  OPENAI_API_KEY: { schema: (value) => value },
});
```

The abort signal stops the model call when the user presses Stop or leaves. Add your own authentication before you deploy the route.

The page creates the client. `AISDKChat()` is one conversation and posts to `/api/chat`; for a sidebar of several, use `AISDKThreads()` and add a [thread list](./references/ui.md#thread-list).

```svelte title="src/routes/+page.svelte"
<script lang="ts">
  import { AISDKChat } from "@assistant-ui/ai-sdk";
  import { AuiConfig, provideAui } from "@assistant-ui/svelte";
  import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
  import Thread from "../lib/Thread.svelte";

  provideAui(
    AuiConfig({
      threads: AISDKChat({
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
      }),
    }),
  );
</script>

<Thread />
```

Turn server rendering off for every page that calls `provideAui`. The chat lives in the browser, and the server would build a runtime for each request only to discard it:

```ts title="src/routes/+page.ts"
export const ssr = false;
```

Builders and readers run during component initialization, in components below the one that calls `provideAui`:

```svelte title="src/lib/Thread.svelte"
<script lang="ts">
  import {
    composerCancel,
    composerInput,
    composerSend,
    threadMessages,
    threadViewport,
    useAuiState,
  } from "@assistant-ui/svelte";
  import Message from "./Message.svelte";

  const messages = threadMessages();
  const viewport = threadViewport();
  const input = composerInput();
  const send = composerSend();
  const cancel = composerCancel();
  const canCancel = useAuiState((s) => s.composer.canCancel);
</script>

<div {@attach viewport.attach} style="height: 80dvh; overflow-y: auto">
  {#each messages.items as _, index}
    <Message item={messages.item(index)} />
  {/each}
</div>

<textarea {...input.props} aria-label="Message" rows="1"></textarea>
{#if canCancel.current}
  <button {...cancel.props}>Stop</button>
{:else}
  <button {...send.props}>Send</button>
{/if}
```

Each row gets a handle, `item`. Passed to a builder or to `useAuiState`, it scopes them to that message:

```svelte title="src/lib/Message.svelte"
<script lang="ts">
  import {
    messageParts,
    useAuiState,
    type MessageItem,
  } from "@assistant-ui/svelte";

  let { item }: { item: MessageItem } = $props();

  // The handle belongs to this position in the list and never changes.
  // svelte-ignore state_referenced_locally
  const scope = { item };

  const parts = messageParts(scope);
  const role = useAuiState((s) => s.message.role, scope);
  const failed = useAuiState(
    (s) =>
      s.message.status?.type === "incomplete" &&
      s.message.status.reason === "error",
    scope,
  );
</script>

<article data-role={role.current}>
  <strong>{role.current === "user" ? "You" : "Assistant"}</strong>
  {#each parts.items as part}
    {#if part.type === "text"}
      <p style="white-space: pre-line">{part.text}</p>
    {/if}
  {/each}
  {#if failed.current}
    <p role="alert">Something went wrong.</p>
  {/if}
</article>
```

This renders text only. Markdown, reasoning, tool calls, editing and attachments are in [ui](./references/ui.md).

## Svelte without SvelteKit

The same components work in a plain Vite app: call `provideAui` in the root component. Vite has no server route, so run one yourself and send `/api` to it with `server.proxy`; the [solid](../solid/SKILL.md#vite-chat) skill has such a server, which contains nothing about Solid.

## Reading a React example

| React | Svelte |
| --- | --- |
| `<AssistantRuntimeProvider runtime={useChatRuntime()}>` | `provideAui(AuiConfig({ threads: AISDKThreads() }))` in a parent component |
| `useAuiState(s => ...)` returns the value | Returns an object; read `.current` in markup, `$derived` or `$effect` |
| `useAui()`, `useAuiEvent()` | The same |
| `<ComposerPrimitive.Send>` | `<button {...composerSend().props}>`, with the builder called in the script |
| `<ThreadPrimitive.Messages>` | `{#each messages.items as _, index}` with `messages.item(index)` |
| `<MessagePrimitive.Parts components={...}>` | `{#each parts.items as part}` with a branch on `part.type` |
| A tool UI from a toolkit | A component that takes the part's handle; see [tools](./references/tools.md) |
| `useAssistantInstructions(text)` | `aui.modelContext.register(...)`; see [tools](./references/tools.md#model-context) |

## Gotchas

- **Rows show the wrong message after an edit or a deletion.** The `{#each}` is keyed. A handle belongs to a position, so iterate messages, parts and threads without a key.
- **A builder does nothing after you added `onclick`.** Your handler replaced the builder's. Call `builder.props.onclick(event)` from it; see [ui](./references/ui.md#add-your-own-handler).
- **`A parent provideAui exists`.** A nested call must pass `{ extends: aui }` to inherit or `{ extends: null }` to isolate.
- **A changed option has no effect.** `provideAui(config)` reads a plain config once. Pass a function to keep it live; see [state](./references/state.md#change-the-config).
- **The chat stops after a browser tool ran.** Set `sendAutomaticallyWhen` as above; its default is never.
- **`Failed to resolve import "react"`.** The AI SDK runtime needs `react` installed. Only the external store path runs without it; see [run without React](../runtime/references/vue-solid-svelte.md#run-without-react).

## References

- [ui](./references/ui.md): every builder, message parts, Markdown, editing, branches, attachments, suggestions, thread list, scrolling.
- [state](./references/state.md): `useAuiState`, `useAui`, `useAuiEvent`, scopes, live and nested configs.
- [tools](./references/tools.md): drawing tool calls, answering them, data parts, model context.
- [What Vue, Solid and Svelte share](../runtime/references/vue-solid-svelte.md): AI SDK options, saving chats yourself, Assistant Cloud, external stores, toolkits, running without React, testing.

## Related skills

- [tools](../tools/SKILL.md): tool kinds, server approvals and MCP, which are framework independent.
- [cloud](../cloud/SKILL.md): projects, auth providers and tokens for `AssistantCloud`.
- [streaming](../streaming/SKILL.md): server stream formats.
