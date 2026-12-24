# Flue

`@assistant-ui/flue` connects one durable [Flue](https://flueframework.com/) conversation to a thread. Flue runs the agent, stores the history and streams the reply; the runtime renders it. Use it when the agent is written with Flue. Flue conversations have no approvals and no list, so an app that needs either has to build it.

## Install

```bash
npm install @assistant-ui/react @assistant-ui/flue @flue/react @flue/sdk
npm install @flue/runtime hono
npm install -D @flue/vite vite
```

Keep all `@flue` packages at the same 2.3 or later 2.x version. The second and third line are for the server, which can be a separate project.

## The server

```ts title="vite.config.ts"
import { flue } from "@flue/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [flue()] });
```

```ts title="src/agents/chat.ts"
"use agent";

import { useModel } from "@flue/runtime";

export function ChatAgent() {
  useModel("openai/gpt-6-luna");
  return "You are a helpful assistant.";
}
```

```ts title="src/app.ts"
import { createAgentRouter } from "@flue/runtime/routing";
import { Hono } from "hono";
import { ChatAgent } from "./agents/chat.ts";

const app = new Hono();
app.route("/api/agents/chat", createAgentRouter(ChatAgent));

export default app;
```

```ts title="src/db.ts"
import { sqlite } from "@flue/runtime/node";

export default sqlite("./data/flue.db");
```

Put `OPENAI_API_KEY` in `.env.local` and run `npx vite dev --port 8791`. Without `src/db.ts` a built server keeps conversations in memory and loses them on restart. On Cloudflare leave that file out, because storage is built in there.

## The client

The runtime addresses one conversation by URL: the mount path plus an id that your app chooses.

```tsx title="components/flue-chat.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  SimpleImageAttachmentAdapter,
} from "@assistant-ui/react";
import { useFlueRuntime } from "@assistant-ui/flue";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const adapters = { attachments: new SimpleImageAttachmentAdapter() };

export function FlueChat({ conversationId }: { conversationId: string }) {
  const runtime = useFlueRuntime({
    url: `/api/agents/chat/${conversationId}`,
    adapters,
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

If the UI and the Flue server run on different ports, forward `/api/agents` to the server. With a Vite frontend that is `server.proxy`, and with Next.js a rewrite:

```ts title="next.config.ts"
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  rewrites: async () => [
    {
      source: "/api/agents/:path*",
      destination: `${process.env.FLUE_URL ?? "http://localhost:8791"}/api/agents/:path*`,
    },
  ],
};

export default nextConfig;
```

## Conversations

- **History and reload:** keep the id, for example in the URL or your database. The same id opens the same history and follows a run that is still going. No history adapter and no resume code are needed.
- **New conversation:** use a new id, such as `crypto.randomUUID()`. The conversation is created by the first message.
- **Several conversations:** store the ids and titles yourself, and change `conversationId` to switch. The runtime replaces the session when the URL changes. The `ThreadList` element shows nothing useful here, because Flue cannot list, rename or delete conversations.

## Access

The agent routes have no access control. Anyone who knows or guesses an id can read and continue that conversation. Check the user before the mount, and tie ids to users:

```ts title="src/app.ts"
import { createAgentRouter } from "@flue/runtime/routing";
import { Hono } from "hono";
import { ChatAgent } from "./agents/chat.ts";
import { getUserId } from "./auth.ts";

const app = new Hono();

app.use("/api/agents/chat/:conversationId/*", async (c, next) => {
  const userId = await getUserId(c.req.raw);
  if (!userId || !c.req.param("conversationId").startsWith(`${userId}_`))
    return c.text("Not found", 404);
  await next();
});
app.route("/api/agents/chat", createAgentRouter(ChatAgent));

export default app;
```

Cookies of the same origin are sent by themselves. For a token, pass a client instead of `url`, and create it only when its inputs change, because a new client starts a new session:

```tsx title="components/use-chat-runtime.ts"
import { useMemo } from "react";
import { useFlueRuntime } from "@assistant-ui/flue";
import { createFlueClient } from "@flue/sdk";

export function useChatRuntime(conversationId: string, token: string) {
  const client = useMemo(
    () =>
      createFlueClient({
        url: `/api/agents/chat/${conversationId}`,
        token,
      }),
    [conversationId, token],
  );
  return useFlueRuntime({ client });
}
```

## Tools, data, attachments, Stop

- **Tools** are defined with `useTool` in the agent and run on the server. Draw a call with a toolkit entry of the same name, `type: "backend"` and `render`; see [tool UI](../../tools/references/tool-ui.md). A tool registered for the browser is never sent to Flue, and there is no way to return a result from the client, so forms and approvals through tool calls do not work.
- **Data:** a `data-<name>` part from the agent becomes a data part called `<name>`. Register `makeAssistantDataUI({ name, render })` inside the provider, or it stays hidden.
- **Attachments:** images and PDFs, as base64. Any other type makes the send fail. `SimpleImageAttachmentAdapter` covers images. For PDFs write an adapter as in the [attachments guide](https://www.assistant-ui.com/docs/guides/attachments) and join both with `CompositeAttachmentAdapter`.
- **Send options:** `getSendOptions(message)` returns extra options for Flue's send, such as `idempotencyKey`.
- **Stop** calls the conversation's abort route, so the run ends on the server. The message then shows as cancelled. Closing the tab does not stop a run.
- **Edit and Regenerate** are not available.

## State beyond the thread

```tsx title="components/flue-status.tsx"
"use client";

import { useFlueRuntimeExtras } from "@assistant-ui/flue";

export function FlueStatus() {
  const { status, error, failedSends, refresh } = useFlueRuntimeExtras();
  return (
    <div role="status">
      {status === "error" && <p>{error?.message}</p>}
      {failedSends.map(({ id, message }) => (
        <p key={id}>{`Not confirmed as delivered: ${message}`}</p>
      ))}
      <button onClick={refresh}>Check again</button>
    </div>
  );
}
```

`status` is `idle`, `connecting`, `submitted`, `streaming` or `error`. A send listed in `failedSends` may still have reached the server if only the answer was lost, so do not resend it blindly. `refresh()` looks again for a conversation that something else created after the page loaded.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Conversations are gone after a deploy | No `src/db.ts` | Add a database adapter |
| The thread reconnects on every render | `client` is created in the component body | Wrap it in `useMemo` |
| 404 on the conversation URL | The frontend does not forward `/api/agents` | Add the proxy or rewrite |
| `Flue only supports image and PDF attachments` | Another file type was attached | Limit the attachment adapter's `accept` |

Docs: https://www.assistant-ui.com/docs/runtimes/flue
