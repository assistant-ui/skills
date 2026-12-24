# Mastra

[Mastra](https://mastra.ai/) is a TypeScript agent framework. Its `@mastra/ai-sdk` package turns an agent run into an AI SDK UI message stream, so the page uses `useChatRuntime` from [ai-sdk.md](./ai-sdk.md) and no Mastra-specific assistant-ui package exists.

Run Mastra inside your Next.js app unless it is already a separate service, or has to scale or deploy on its own.

`@mastra/core` needs Node 22.13 or later. `@mastra/ai-sdk` speaks AI SDK 5, 6 and 7 and assumes 5, so pass `version: "v7"` in every call.

## Inside a Next.js app

```bash
npm install @mastra/core @mastra/ai-sdk @assistant-ui/react @assistant-ui/ai-sdk ai zod
```

Keep Next.js from bundling the Mastra packages. Add the option to the existing config file; a second config file would silently replace the first.

```ts title="next.config.ts"
import { withAui } from "@assistant-ui/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@mastra/*"],
};

export default withAui(nextConfig);
```

`withAui` is only needed for `"use generative"` toolkits. Export the plain config if the project does not have it.

```ts title="mastra/index.ts"
import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";

const findRecipe = createTool({
  id: "find-recipe",
  description: "Find a recipe that uses an ingredient.",
  inputSchema: z.object({ ingredient: z.string() }),
  execute: async ({ ingredient }) => ({ title: `Baked ${ingredient}` }),
});

const chefAgent = new Agent({
  id: "chef-agent",
  name: "Chef Agent",
  instructions: "You are a practical home chef.",
  model: "openai/gpt-6-luna",
  tools: { findRecipe },
});

export const mastra = new Mastra({ agents: { chefAgent } });
```

```ts title="app/api/chat/route.ts"
import { handleChatStream } from "@mastra/ai-sdk";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { mastra } from "@/mastra";

export const maxDuration = 30;

export async function POST(req: Request) {
  const { messages, trigger }: ChatRequest = await req.json();

  const stream = await handleChatStream({
    mastra,
    agentId: "chefAgent",
    version: "v7",
    params: { messages, trigger, abortSignal: req.signal },
    sendReasoning: true,
  });

  return createUIMessageStreamResponse({ stream });
}

type ChatRequest = {
  messages: UIMessage[];
  trigger?: "submit-message" | "regenerate-message";
};
```

The page is the one from [ai-sdk.md](./ai-sdk.md#route-and-page). Set the provider key, here `OPENAI_API_KEY`, in `.env.local`.

`params` takes any Mastra run option next to the messages, so name the fields you accept. Spreading the request body into it would let a caller set `instructions` or `memory`. For an agent with Mastra memory, pass `memory: { thread: id, resource: userId }`, with the user from your own session.

## As a separate server

```bash
npm create mastra@latest
npm install @mastra/ai-sdk
```

```ts title="src/mastra/index.ts"
import { Mastra } from "@mastra/core";
import { chatRoute } from "@mastra/ai-sdk";
import { chefAgent } from "./agents/chefAgent";

export const mastra = new Mastra({
  agents: { chefAgent },
  server: {
    cors: {
      origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000",
      credentials: true,
    },
    apiRoutes: [
      chatRoute({ path: "/chat", agent: "chefAgent", version: "v7" }),
    ],
  },
});
```

`npm run dev` serves it on port 4111. A path such as `/chat/:agentId` exposes every registered agent, by its key or its `id`. That includes the starter project's own agent, which has file and shell tools.

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const transport = new AssistantChatTransport({
  api: "http://localhost:4111/chat",
});

export function Assistant() {
  const runtime = useChatRuntime({ transport });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

Authenticate this server before it is reachable. `chatRoute` passes the request body on as run options, so an open route lets any caller change how the agent runs.

## Tools and instructions from the page

Define tools on the agent where you can; assistant-ui renders their calls and results without extra work. Two things the page can register need wiring:

- **Instructions** arrive in the body as `system`. `chatRoute` adds them to the agent's own. In your own route, read `system` and pass it in `params`.
- **Browser tools** arrive as JSON Schemas in `tools`, which Mastra ignores. Pass them as `clientTools`, in your own route:

```ts title="lib/client-tools.ts"
import type { FrontendTools } from "@assistant-ui/ai-sdk";
import { jsonSchema } from "ai";

export const toClientTools = (tools: FrontendTools = {}) =>
  Object.fromEntries(
    Object.entries(tools).map(([id, { description = "", parameters }]) => [
      id,
      { id, description, inputSchema: jsonSchema(parameters) },
    ]),
  );
```

Use it as `params: { messages, clientTools: toClientTools(tools), ... }`, and set `sendAutomaticallyWhen` on the runtime. Do not pass `frontendTools(tools)` here: Mastra calls its `toModelOutput` differently, and the model receives `null` instead of the result.

## Errors

A failed model call does not reject `handleChatStream`. It arrives in the stream as JSON with the error's `name` and `message`, and the page shows that text as it is. Pass `onError: (error) => string` to choose what the user sees.
