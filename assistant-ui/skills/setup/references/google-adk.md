# Google ADK

`@assistant-ui/react-google-adk` renders agents built with Google's Agent Development Kit. Use it when the agent is an ADK agent, in TypeScript inside your own app or behind an ADK server in any language. It covers what ADK adds to a chat: tool confirmations, credential requests, session state, artifacts and agent transfers.

## Contents

- [Install and wiring](#install-and-wiring)
- [Threads and history](#threads-and-history)
- [Connecting to an ADK server](#connecting-to-an-adk-server)
- [Approvals, credentials and questions](#approvals-credentials-and-questions)
- [Tools](#tools)
- [Session state](#session-state)
- [Stop, edit, attachments](#stop-edit-attachments)
- [Gotchas](#gotchas)

## Install and wiring

```bash
npm install @assistant-ui/react @assistant-ui/react-google-adk @google/adk zod
```

Only the server uses `@google/adk`. It reads the Gemini key from `GOOGLE_GENAI_API_KEY`, `GOOGLE_API_KEY` or `GEMINI_API_KEY`.

```ts title="lib/adk-runner.ts"
import {
  FunctionTool,
  InMemorySessionService,
  LlmAgent,
  Runner,
} from "@google/adk";
import { z } from "zod";

const deleteFile = new FunctionTool({
  name: "delete_file",
  description: "Delete a file.",
  parameters: z.object({ path: z.string() }),
  requireConfirmation: true,
  execute: async ({ path }) => ({ deleted: path }),
});

const agent = new LlmAgent({
  name: "assistant",
  model: "gemini-3.8-flash",
  instruction: "You are a helpful assistant.",
  tools: [deleteFile],
});

// Survives dev reloads, and is shared by every route that imports this file.
const store = globalThis as { adkSessions?: InMemorySessionService };
store.adkSessions ??= new InMemorySessionService();

export const appName = "my-app";
export const runner = new Runner({
  agent,
  appName,
  sessionService: store.adkSessions,
});
```

```ts title="app/api/adk/route.ts"
import { createAdkApiRoute } from "@assistant-ui/react-google-adk/server";
import { StreamingMode } from "@google/adk";
import { runner } from "@/lib/adk-runner";
import { requireUser } from "@/lib/auth";

export const POST = createAdkApiRoute({
  runner,
  userId: async (req) => (await requireUser(req)).id,
  sessionId: (_req, clientSessionId) => {
    if (!clientSessionId) throw new Error("Missing ADK session id");
    return clientSessionId;
  },
  resolveRunConfig: () => ({ streamingMode: StreamingMode.SSE }),
});
```

`requireUser` is your session check. The session id comes from the browser, so it selects a conversation but proves nothing: access is scoped by `userId`. The route creates a missing session on the first message. Without `resolveRunConfig` ADK sends each reply as one block instead of streaming it.

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { createAdkStream, useAdkRuntime } from "@assistant-ui/react-google-adk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const stream = createAdkStream({ api: "/api/adk" });

export function Assistant() {
  const runtime = useAdkRuntime({
    stream,
    unstable_allowCancellation: true,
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

`unstable_allowCancellation` adds the Stop button. The name can change in any release.

## Threads and history

With the wiring above, threads live in memory and are gone after a reload. `createAdkSessionAdapter` turns ADK sessions into a thread list and rebuilds messages from their events. It calls ADK's session REST paths, which this route serves from your own runner:

```ts title="app/api/adk/apps/[app]/users/[user]/sessions/[[...id]]/route.ts"
import { appName, runner } from "@/lib/adk-runner";
import { requireUser } from "@/lib/auth";

type Context = { params: Promise<{ id?: string[] }> };

// The user in the URL is ignored. The signed-in user decides.
const scope = async (req: Request, { params }: Context) => ({
  appName,
  userId: (await requireUser(req)).id,
  sessionId: (await params).id?.[0],
});

export async function GET(req: Request, context: Context) {
  const { sessionId, ...owner } = await scope(req, context);
  if (sessionId === undefined) {
    const { sessions } = await runner.sessionService.listSessions(owner);
    return Response.json(sessions);
  }
  const session = await runner.sessionService.getSession({
    ...owner,
    sessionId,
  });
  return session ? Response.json(session) : new Response(null, { status: 404 });
}

export async function POST(req: Request, context: Context) {
  const { sessionId: _, ...owner } = await scope(req, context);
  return Response.json(await runner.sessionService.createSession(owner));
}

export async function DELETE(req: Request, context: Context) {
  const { sessionId, ...owner } = await scope(req, context);
  if (sessionId === undefined) return new Response(null, { status: 404 });
  await runner.sessionService.deleteSession({ ...owner, sessionId });
  return new Response(null, { status: 204 });
}
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import {
  createAdkSessionAdapter,
  createAdkStream,
  useAdkRuntime,
} from "@assistant-ui/react-google-adk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

const stream = createAdkStream({ api: "/api/adk" });
const { adapter, load } = createAdkSessionAdapter({
  apiUrl: "/api/adk",
  appName: "my-app",
  userId: "me",
});

export function Assistant() {
  const runtime = useAdkRuntime({
    stream,
    sessionAdapter: adapter,
    load,
    unstable_allowCancellation: true,
  });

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

- Pass both: `sessionAdapter` supplies the list and `load` the messages.
- ADK sessions have no title and no archive, so rename and archive calls succeed and change nothing. For titles, wrap the adapter and store them yourself.
- `InMemorySessionService` loses everything on a restart. In production pass a persistent service to `Runner`, such as ADK's `DatabaseSessionService`.
- With Assistant Cloud pass `cloud`, `create` (return the ADK session id as `externalId`) and `load`. `sessionAdapter` wins over `cloud`, `create` and `delete`, so do not pass both.

## Connecting to an ADK server

Without a route of your own, give both helpers the server address and `appName` and `userId`. The stream then posts to `/run_sse` on the ADK server.

```ts title="lib/adk-direct.ts"
import {
  createAdkSessionAdapter,
  createAdkStream,
} from "@assistant-ui/react-google-adk";

const server = "http://localhost:8000";
const appName = "my_agent";
const userId = "local-user";

export const stream = createAdkStream({ api: server, appName, userId });
export const { adapter, load, artifacts } = createAdkSessionAdapter({
  apiUrl: server,
  appName,
  userId,
});
```

The browser names the user here, so this suits local work or a server that checks the `headers` you add to both helpers. In production put a proxy with your own user check in front. The server also has to allow your origin through CORS.

## Approvals, credentials and questions

A tool with `requireConfirmation: true` (or a predicate over its arguments) pauses before it runs. The runtime shows that as a tool approval, so the stock `Thread` renders Allow and Deny without client code. ADK takes only yes or no, so a deny reason is not sent.

| ADK asks for | Read it with | Answer it with |
| --- | --- | --- |
| A confirmation | the tool approval, or `useAdkToolConfirmations()` for `hint` and `payload` | Allow or Deny, or `useAdkConfirmTool()(toolCallId, confirmed, payload)` |
| A credential | `useAdkAuthRequests()` | `useAdkSubmitAuth()(toolCallId, credential)` |
| An answer from a workflow's `RequestInput` | the `adk_request_input` tool call | `useAdkSubmitInput()(toolCallId, value)` |

For OAuth your app owns the browser round trip. Open the `authUri` that ADK put in the request, then hand back the full URL the user was redirected to. ADK exchanges the code itself.

```tsx title="components/auth-requests.tsx"
"use client";

import {
  useAdkAuthRequests,
  useAdkSubmitAuth,
  type AdkAuthCredential,
} from "@assistant-ui/react-google-adk";

type AuthConfig = { exchangedAuthCredential?: AdkAuthCredential };

export function AuthRequests() {
  const requests = useAdkAuthRequests();
  const submitAuth = useAdkSubmitAuth();

  return requests.map(({ toolCallId, authConfig }) => (
    <button
      key={toolCallId}
      onClick={async () => {
        const authUri = (authConfig as AuthConfig).exchangedAuthCredential
          ?.oauth2?.authUri;
        // Your popup or redirect flow. Resolves with the redirect URL.
        const authResponseUri = await completeOAuth(authUri);
        await submitAuth(toolCallId, {
          authType: "oauth2",
          oauth2: { authResponseUri },
        });
      }}
    >
      Sign in
    </button>
  ));
}
```

An `adk_request_input` call has no UI of its own. Register a renderer for that name with `type: "backend"` that shows `args.message` and calls `useAdkSubmitInput()`. See [tool UI](../../tools/references/tool-ui.md).

## Tools

ADK runs its own tools. To render one, register a toolkit entry of the same name with `type: "backend"` and `render`.

A tool that the browser runs has to be a `LongRunningFunctionTool` on the agent. A registered `execute` runs only for a call that ADK marked as long running. For any other tool ADK answers the call itself and the browser version never runs. The same rule covers a form that calls `addResult`. When several such calls are open in one run, the runtime sends their results together.

## Session state

`useAdkSessionState()` returns the state the events have reported so far. `useAdkAppState()`, `useAdkUserState()` and `useAdkTempState()` return the keys with the `app:`, `user:` or `temp:` prefix, without the prefix.

To change state from the client, send a delta with a message:

```tsx title="components/tone-button.tsx"
"use client";

import { useAdkSend } from "@assistant-ui/react-google-adk";

export function FormalToneButton() {
  const send = useAdkSend();
  return (
    <button
      onClick={() =>
        send(
          [
            {
              id: crypto.randomUUID(),
              type: "human",
              content: "Use a formal tone from now on.",
            },
          ],
          { stateDelta: { tone: "formal" } },
        )
      }
    >
      Formal tone
    </button>
  );
}
```

`createAdkApiRoute` drops `stateDelta` and `runConfig` from the browser unless you pass `resolveStateDelta` and `resolveRunConfig`. Return only keys you checked. A client that can write `app:` keys changes state for every user.

Other hooks: `useAdkAgentInfo()` (active agent and branch), `useAdkArtifacts()` (file name to version; load the content with `artifacts` from the session adapter), `useAdkEscalation()`, `useAdkMessageMetadata()` (grounding, citations, token usage). Transfers between agents reach `eventHandlers.onAgentTransfer`.

## Stop, edit, attachments

- **Stop** closes the request, and the route then stops the ADK run. There is no rejoin: a reload during a run loads what the session has stored.
- **Edit and Regenerate** are hidden until you pass `getCheckpointId(sessionId, parentMessages)`, which returns the invocation id of the turn to replace. They work against an ADK Python server 2.14 or later. The route from `createAdkApiRoute` answers 409 unless your runner implements `runFromCheckpoint`. See the [API reference](https://www.assistant-ui.com/docs/runtimes/google-adk/api).
- **Attachments:** pass `adapters: { attachments }`. Files go to the model as `inlineData`, or as `fileData` for a URL.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Replies appear all at once | ADK's streaming mode defaults to none | Return `streamingMode: StreamingMode.SSE` from `resolveRunConfig` |
| `runConfig` or `stateDelta` has no effect | The route ignores client values | Add the matching resolver |
| A browser tool never executes | The agent declares it as a normal tool | Use `LongRunningFunctionTool` |
| The conversation is gone after a server restart | `InMemorySessionService` | Use a persistent session service |
| `No pending ADK tool confirmation for approval id` | The confirmation was answered already | Read the pending list again instead of keeping ids |

Docs: https://www.assistant-ui.com/docs/runtimes/google-adk/overview
