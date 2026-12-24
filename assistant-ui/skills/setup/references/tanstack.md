# TanStack Start, React Router and Vite

`@assistant-ui/react` runs in any React app. Outside Next.js three things differ: `assistant-ui init` does not fit, because it writes Next.js files; the chat route is written in your framework's form; and `"use generative"` files need the Vite plugin.

For a new project, `create my-app -e with-tanstack` and `create my-app -e with-react-router` scaffold working apps. Both call OpenAI directly and keep messages in `useExternalStoreRuntime`. To get AI SDK tools, approvals and attachments, replace their provider and server code with the files below.

## Install

In an existing app, add the components with the shadcn CLI. It needs Tailwind CSS 4, the `@/*` path alias in `tsconfig.json`, and a `components.json`; run `npx shadcn@latest init` if that is missing. Then register the assistant-ui registry:

```json title="components.json"
{
  "registries": {
    "@assistant-ui": "https://r.assistant-ui.com/styles/{style}/{name}.json"
  }
}
```

```bash
npx shadcn@latest add @assistant-ui/thread
npm install @assistant-ui/react @assistant-ui/ai-sdk ai @ai-sdk/openai zod
```

## The chat handler

All three setups can share one handler that takes a `Request` and returns a `Response`. It is the AI SDK route from [ai-sdk.md](./ai-sdk.md#route-and-page) without the Next.js parts:

```ts title="src/server/chat.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";

export async function handleChat(request: Request) {
  const { messages, system, tools } = await request.json();
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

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
}
```

```tsx title="src/components/assistant.tsx"
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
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

## TanStack Start

```ts title="src/routes/api/chat.ts"
import { createFileRoute } from "@tanstack/react-router";
// Adds the `server` option to the route type.
import type {} from "@tanstack/react-start";
import { handleChat } from "@/server/chat";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: { POST: ({ request }) => handleChat(request) },
  },
});
```

```tsx title="src/routes/index.tsx"
import { createFileRoute } from "@tanstack/react-router";
import { Assistant } from "@/components/assistant";

export const Route = createFileRoute("/")({ component: Assistant });
```

The runtime posts to `/api/chat`, so nothing on the page changes. Put `OPENAI_API_KEY` in `.env`.

If the build fails with `UNLOADABLE_DEPENDENCY` on `shiki/wasm` after you add syntax highlighting, and the project uses the Nitro plugin, set `wasm: false` in `nitro({ ... })`.

## React Router

In framework mode, a resource route exports an `action`:

```ts title="app/routes/api.chat.ts"
import { handleChat } from "../server/chat";

export const action = ({ request }: { request: Request }) =>
  handleChat(request);
```

Register it with `route("api/chat", "routes/api.chat.ts")` in `app/routes.ts`, and render `<Assistant />` from a page route.

## Plain Vite

A Vite single-page app has no server, and the model key must not be in the bundle. Run `handleChat` on any server that uses web requests, such as Hono:

```ts title="server/index.ts"
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { handleChat } from "../src/server/chat";

const app = new Hono();
app.post("/api/chat", (c) => handleChat(c.req.raw));

serve({ fetch: app.fetch, port: 8787 });
```

In development, let Vite forward the path, so the page keeps the default URL and needs no CORS:

```ts title="vite.config.ts"
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths(), tailwindcss(), react()],
  server: { proxy: { "/api": "http://localhost:8787" } },
});
```

In production, serve both from one origin, or give `AssistantChatTransport` the absolute URL and allow the page's origin in the server's CORS policy.

## Tools in one file

A `"use generative"` toolkit keeps a tool's schema, server code and UI in one file, and needs a compiler. Add `aui()` from `@assistant-ui/vite`; its position in the list does not matter:

```ts title="vite.config.ts"
import { aui } from "@assistant-ui/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [aui(), tanstackStart(), viteReact()],
});
```

The route then builds its tools with `AISDKToolkit`, as in [ai-sdk.md](./ai-sdk.md#tools). In a single-page app whose server does not import the same file, use `aui({ backendless: true })`, or the browser tools' schemas never reach the model. For writing the toolkit, see [tools](../../tools/SKILL.md).
