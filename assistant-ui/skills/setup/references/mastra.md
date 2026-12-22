# Mastra Integration

[Mastra](https://mastra.ai/) is an open-source TypeScript agent framework (memory, tool calling, workflows, RAG, evals). There is no `@assistant-ui/react-mastra` package; you wire it through the standard [AI SDK runtime](./ai-sdk.md) by routing your API endpoint through Mastra's agent stream. The client side is always `useChatRuntime` from `@assistant-ui/ai-sdk`; the only choice is where the Mastra agent lives.

## Contents

- [Full-stack](#full-stack-in-process) | [Separate server](#separate-server)

## Full-stack (in-process)

One Next.js app: agent, API route, and frontend in the same project. Lowest friction, one deploy target. `@mastra/core` requires Node 22.13 or newer.

```bash
npm install @mastra/core@latest @mastra/ai-sdk@latest zod@latest
```

Add `serverExternalPackages` to the existing Next.js config so Next.js loads the Mastra packages from `node_modules` instead of bundling them into the route. Keep everything else in that file, and don't add a second config: `next.config.mjs` takes precedence over `next.config.ts`, which silently drops `withAui`. In a new assistant-ui project the result is:

```ts title="next.config.ts"
import { withAui } from "@assistant-ui/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@mastra/*"],
};

export default withAui(nextConfig);
```

```ts title="mastra/agents/chefAgent.ts"
import { Agent } from "@mastra/core/agent";

export const chefAgent = new Agent({
  id: "chef-agent",
  name: "Chef Agent",
  instructions: "You are Michel, a practical home chef.",
  model: "openai/gpt-5.6-luna",
});
```

```ts title="mastra/index.ts"
import { Mastra } from "@mastra/core";
import { chefAgent } from "./agents/chefAgent";

export const mastra = new Mastra({ agents: { chefAgent } });
```

```ts title="app/api/chat/route.ts"
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { toAISdkStream } from "@mastra/ai-sdk";
import { mastra } from "@/mastra";

export async function POST(req: Request) {
  const { messages } = await req.json();
  const agent = mastra.getAgent("chefAgent");
  const stream = await agent.stream(messages);

  const uiMessageStream = createUIMessageStream({
    originalMessages: messages,
    execute: ({ writer }) => {
      writer.merge(toAISdkStream(stream, { from: "agent", version: "v7" }));
    },
  });
  return createUIMessageStreamResponse({ stream: uiMessageStream });
}
```

`agent.stream()` returns Mastra's native stream; `toAISdkStream` converts it to an AI SDK stream. `@mastra/ai-sdk` supports AI SDK v5, v6, and v7 and defaults to v5, so set `version` to the major of the installed `ai` package, here and in `chatRoute`.

A failed model call doesn't make `agent.stream()` throw; it arrives as an error part carrying the provider's message. Pass `onError` to `toAISdkStream` to log it or replace the text.

## Separate server

Mastra runs as its own service; the frontend hits it over HTTP. Independent scaling and deploys, at the cost of one extra hop and CORS.

```bash
npx create-mastra@latest
cd your-mastra-server
npm install @mastra/ai-sdk@latest
```

Set the model provider key (`OPENAI_API_KEY`, etc.) in the Mastra project's `.env`, and define `chefAgent` in `src/mastra/agents/chefAgent.ts` as above.

```ts title="src/mastra/index.ts"
import { Mastra } from "@mastra/core";
import { chatRoute } from "@mastra/ai-sdk";
import { chefAgent } from "./agents/chefAgent";

export const mastra = new Mastra({
  agents: { chefAgent },
  server: {
    cors: { origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000", credentials: true },
    apiRoutes: [chatRoute({ path: "/chat/:agentId", version: "v7" })],
  },
});
```

`:agentId` matches the agent's `id` or its key in `agents`, not its `name`, so both `/chat/chef-agent` and `/chat/chefAgent` work. Every registered agent is reachable through this route, including the starter's own `agent`, which has file and shell tools; remove it if the frontend shouldn't reach it. The Mastra server defaults to `http://localhost:4111`.

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useChatRuntime({
    transport: new AssistantChatTransport({ api: process.env.NEXT_PUBLIC_MASTRA_URL! }),
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

```sh title=".env.local"
NEXT_PUBLIC_MASTRA_URL=http://localhost:4111/chat/chefAgent
```

Without CORS configured on the Mastra side, the browser blocks the request and the chat silently fails. In production, gate the route with a header or cookie check and forward credentials via `AssistantChatTransport`'s `headers`/`credentials` options.
