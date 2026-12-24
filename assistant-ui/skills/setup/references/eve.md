# Eve

`@assistant-ui/eve` renders agents built with Eve, Vercel's framework where an agent is a folder of files. Use it for an app that has an `agent/` directory, or for a new Next.js app that should run durable agents on Vercel. Eve keeps the session, runs the tools and survives restarts; assistant-ui renders messages, reasoning, tool calls and approvals.

## Install and wiring

A new app:

```bash
npx assistant-ui@latest create my-app -t eve --force
```

An existing Next.js app, on Node.js 24 or later:

```bash
npm install @assistant-ui/react @assistant-ui/eve eve
```

`withEve` serves the agent on the app's own origin under `/eve/v1`, so there is no route to write:

```ts title="next.config.ts"
import type { NextConfig } from "next";
import { withEve } from "eve/next";

const nextConfig: NextConfig = {};

export default withEve(nextConfig);
```

In a project that already wraps the config with `withAui` from `@assistant-ui/next`, use `withEve(withAui(nextConfig))`.

```ts title="agent/agent.ts"
import { defineAgent } from "eve";

export default defineAgent({
  model: "anthropic/claude-sonnet-5",
});
```

```md title="agent/instructions.md"
You are a concise assistant. Use tools when they help.
```

A model id written as a string goes through the Vercel AI Gateway. Set `AI_GATEWAY_API_KEY` in `.env.local`, or link the Vercel project. To call a provider directly, pass an AI SDK model object instead, and add `modelContextWindowTokens` if the Gateway catalog does not know the model.

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useEveAgentRuntime } from "@assistant-ui/eve";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useEveAgentRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

`useEveAgentRuntime` takes every option of Eve's `useEveAgent`, such as `agent`, `baseUrl`, `auth` and `onError`. Eve reads the connection options once, so remount with a `key` to change them.

## Let users in

By default Eve accepts localhost and trusted Vercel callers. **Every browser user in production gets a 401** until you add a channel file that checks your own session:

```ts title="agent/channels/eve.ts"
import { localDev, vercelOidc, type AuthFn } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { getSession } from "@/lib/auth";

const appSession: AuthFn<Request> = async (request) => {
  const session = await getSession(request);
  if (!session) return null;
  return {
    authenticator: "app",
    principalId: session.userId,
    principalType: "user",
    attributes: {},
  };
};

export default eveChannel({
  auth: [appSession, vercelOidc(), localDev()],
});
```

Eve tries the entries in order. A session is open only to the user who created it, so `principalId` has to be stable. An app that uses tokens instead of cookies passes `auth: { bearer: async () => token }` to `useEveAgentRuntime`.

## Sessions and threads

**One conversation that survives a reload.** Save the session id when Eve creates it, and pass it back with `resume: true`. Eve replays the conversation and follows a turn that is still running.

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useEveAgentRuntime } from "@assistant-ui/eve";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant({
  sessionId,
  onSession,
}: {
  sessionId?: string;
  onSession: (sessionId: string) => void;
}) {
  const runtime = useEveAgentRuntime({
    ...(sessionId && {
      initialSession: { sessionId, streamIndex: 0 },
      resume: true,
    }),
    onSessionChange: (session) => {
      if (session) onSession(session.sessionId);
    },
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

Render it with the stored id, for example from the URL or your database. Change its `key` only when the user picks another conversation. If the key follows the id of a session that was just created, the component remounts in the middle of the first reply.

**A thread list.** Eve has no list of sessions. With Assistant Cloud pass `cloud`: each cloud thread keeps one Eve session and opening it resumes that session.

```tsx title="app/cloud-assistant.tsx"
"use client";

import { AssistantCloud, AssistantRuntimeProvider } from "@assistant-ui/react";
import { useEveAgentRuntime } from "@assistant-ui/eve";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
});

export function CloudAssistant() {
  const runtime = useEveAgentRuntime({ cloud });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="grid h-dvh grid-cols-[240px_1fr]">
        <ThreadList />
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

With `cloud`, the options `session`, `initialSession`, `initialEvents` and `resume` are not used, and adding or removing `cloud` later throws. Deleting a thread does not delete the Eve session, because Eve has no call for that.

`useEveReset()` starts a new conversation. It does not cancel a turn that still runs on the server. `useEveSession()`, `useEveEvents()` and `useEveError()` expose the raw session, the event log and the last error.

## Approvals, questions and sign-in

**Approvals** are set on the tool. The stock `Thread` renders Approve and Deny:

```ts title="agent/tools/refund_charge.ts"
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

export default defineTool({
  description: "Refund a charge.",
  inputSchema: z.object({ chargeId: z.string(), amount: z.number() }),
  approval: always(),
  async execute({ chargeId, amount }) {
    return refund(chargeId, amount);
  },
});
```

The file name is the tool name. The wait is durable, so the user can answer days later from the resumed session.

**Questions** come from Eve's `ask_question` tool (`npx eve add tool/ask_question`). They arrive as an approval with options or a text field. The default renderer shows them inside the tool group, like a step of the trace. For a question that stands on its own, install the matching renderer and register its toolkit:

```bash
npx shadcn@latest add https://r.assistant-ui.com/eve-ask-question.json
```

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useEveAgentRuntime } from "@assistant-ui/eve";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { eveAskQuestionToolkit } from "@/components/eve-ask-question";

const config = AuiConfig({ tools: Tools({ toolkit: eveAskQuestionToolkit }) });

export function Assistant() {
  const runtime = useEveAgentRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

While a question is open, a chat message that matches an option answers it. If the question takes free text, any message does. Any other message withdraws the question.

**Sign-in for a connector** arrives as a data part named `authorization`. Nothing shows until you register a renderer:

```tsx title="components/eve-authorization.tsx"
"use client";

import type { EveAuthorizationData } from "@assistant-ui/eve";
import { makeAssistantDataUI } from "@assistant-ui/react";

// Mount <EveAuthorization /> once inside AssistantRuntimeProvider.
export const EveAuthorization = makeAssistantDataUI<EveAuthorizationData>({
  name: "authorization",
  render: ({ data }) => {
    const label = data.displayName ?? data.name;
    if (data.state !== "required")
      return <p>{`${label}: ${data.outcome ?? "completed"}`}</p>;
    return (
      <div>
        <p>{data.instructions ?? `Sign in to ${label} to continue.`}</p>
        {data.userCode && <code>{data.userCode}</code>}
        {data.url && (
          <a href={data.url} target="_blank" rel="noreferrer">
            Continue to sign in
          </a>
        )}
      </div>
    );
  },
});
```

## Tools, context, attachments, Stop

- **Tools** run only in Eve. A frontend tool of the same name never executes. To draw a call, register an entry with `type: "backend"` and `render`. See [tool UI](../../tools/references/tool-ui.md).
- **Client context:** the message's `runConfig.custom` goes to Eve as `clientContext`, and Eve shows it to the model as text. Use it for things like the current page. It cannot choose a model, and it must not hold secrets.
- **Attachments:** pass `adapters: { attachments }`, or `cloud`, which uploads to Assistant Cloud. Images, files and audio go to Eve as file parts.
- **Stop** cancels the turn on the server. A closed tab does not.
- **Edit and Regenerate** are not available, because a session only grows. Send a new message instead.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Works locally, 401 in production | No channel file with your auth | Add `agent/channels/eve.ts` |
| An old conversation opens empty | `initialSession` without `resume: true` | Pass both, with `streamIndex: 0` |
| The first reply is cut off and the page remounts | The router or a `key` changed when the session id appeared. Next.js also patches `window.history` | Change the URL with `History.prototype.replaceState.call(window.history, window.history.state, "", url)` and keep the `key` |
| `cannot add or remove cloud after it mounts` | `cloud` was set after the first render | Create the client before rendering, or remount with a `key` |
| `This thread has no eve session to send to` | The cloud thread was not created by the Eve runtime | Start a new thread |

Docs: https://www.assistant-ui.com/docs/runtimes/eve/overview
