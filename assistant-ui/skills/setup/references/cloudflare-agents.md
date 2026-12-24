# Cloudflare Agents

[Cloudflare Agents](https://developers.cloudflare.com/agents/) runs each agent as a Durable Object with its own SQLite message history and a WebSocket to the browser. `useAgentChat` from `@cloudflare/ai-chat` returns the same shape as the AI SDK's `useChat`, so `useAISDKRuntime` accepts it and no adapter package is needed.

Two projects are involved: a Worker that runs the agent, and your React app.

## Worker

```bash
npm create cloudflare@latest my-agent -- --type=hello-world --ts
cd my-agent
npm install agents @cloudflare/ai-chat ai @ai-sdk/react @ai-sdk/openai react zod
```

```ts title="src/chat.ts"
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type ToolSet,
} from "ai";

export type Env = {
  OPENAI_API_KEY: string;
  Chat: DurableObjectNamespace<Chat>;
};

const tools: ToolSet = {};

export class Chat extends AIChatAgent<Env> {
  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const result = streamText({
      model: openai("gpt-6-luna"),
      messages: await convertToModelMessages(this.messages, { tools }),
      tools,
      stopWhen: isStepCount(10),
      abortSignal: options?.abortSignal,
    });
    return createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream }),
    });
  }
}
```

`this.messages` is the stored history of this one agent instance; the class saves both sides of the conversation itself. With `nodejs_compat`, `openai` reads its key from the Worker's secrets through `process.env`. Return a `Response`, not the `streamText` result.

```ts title="src/index.ts"
import { routeAgentRequest } from "agents";
import { Chat, type Env } from "./chat";

export { Chat };

// Replace with a check that this token may open this conversation.
const mayOpen = async (token: string | null, chatId: string) =>
  token === `dev-${chatId}`;

const guard = async (request: Request, route: { name: string }) => {
  const token = new URL(request.url).searchParams.get("token");
  if (!(await mayOpen(token, route.name)))
    return new Response("Unauthorized", { status: 401 });
};

export default {
  async fetch(request: Request, env: Env) {
    const response = await routeAgentRequest(request, env, {
      cors: {
        "Access-Control-Allow-Origin": "http://localhost:3000",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
      onBeforeConnect: guard,
      onBeforeRequest: guard,
    });
    return response ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
```

```json title="wrangler.jsonc"
{
  "name": "my-agent",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "durable_objects": {
    "bindings": [{ "name": "Chat", "class_name": "Chat" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Chat"] }]
}
```

The class must be exported from the entry file, match `class_name`, and be listed under `new_sqlite_classes`. Put `OPENAI_API_KEY=...` in `.dev.vars` for `npx wrangler dev` (port 8787), and run `npx wrangler secret put OPENAI_API_KEY` before deploying.

## React app

```bash
npx shadcn@latest add @assistant-ui/thread
npm install @assistant-ui/react @assistant-ui/ai-sdk agents @cloudflare/ai-chat ai @ai-sdk/react
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAISDKRuntime } from "@assistant-ui/ai-sdk";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { useAgent } from "agents/react";
import { Suspense } from "react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

function Chat({ chatId, token }: { chatId: string; token: string }) {
  const agent = useAgent({
    agent: "Chat",
    name: chatId,
    host: process.env.NEXT_PUBLIC_AGENT_HOST!,
    query: { token },
  });
  const chat = useAgentChat({ agent });
  const runtime = useAISDKRuntime(chat);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}

export function Assistant(props: { chatId: string; token: string }) {
  return (
    <Suspense fallback={null}>
      <Chat key={props.chatId} {...props} />
    </Suspense>
  );
}
```

Set `NEXT_PUBLIC_AGENT_HOST=http://localhost:8787`, and delete the `app/api/chat` route if a scaffold created one. `useAgentChat` loads the stored history over HTTP and suspends while it does, hence the `Suspense`.

## What to know

- **`name` selects the conversation.** Each name is its own agent with its own history. Use a conversation id, and check on the server that the user may open it; anyone who can reach the route can otherwise read any conversation by its name.
- **Authenticate in both hooks.** `onBeforeConnect` covers the WebSocket and `onBeforeRequest` the history request; `query` is sent with both. A browser cannot set headers on a WebSocket, so use a short-lived token in `query`, or a cookie when both sides share an origin.
- **A list of conversations is yours to build.** `useChatRuntime` and its `cloud` option create their own `useChat` and do not fit here. Keep the ids in your database and change `chatId`, or run this hook inside `useRemoteThreadListRuntime`, see [remote-adapter](../../thread-list/references/remote-adapter.md).
- **Instructions and tools registered in the page do not reach the agent.** Define both in `onChatMessage`.
- **Edited turns stay in the agent's history.** `useAgentChat` sends every message change to the agent, which adds and updates messages but does not delete the ones an edit replaces. The model still sees them, and they return after a reload. To erase a conversation, call `chat.clearHistory()`.
- `chat.isStreaming` is also true for replies the server started, for example after a scheduled task.
- Both Cloudflare packages are before 1.0 and change between minor versions, so pin the versions you tested, and keep the two in step.
