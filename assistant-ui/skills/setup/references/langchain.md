# LangChain and LangGraph with useStreamRuntime

`@assistant-ui/react-langchain` wraps `useStream` from `@langchain/react`. It renders any graph served by a LangGraph Agent Server (`langgraph dev`, `langgraphjs dev`, or a LangSmith deployment), including agents built with `create_agent` and deep agents.

## Contents

- [Which LangGraph package](#which-langgraph-package)
- [Install](#install)
- [Minimal wiring](#minimal-wiring)
- [Production proxy](#production-proxy)
- [Threads and history](#threads-and-history)
- [Approvals and interrupts](#approvals-and-interrupts)
- [Agent state](#agent-state)
- [Tools and generated UI](#tools-and-generated-ui)
- [Attachments, run config, cancel and resume](#attachments-run-config-cancel-and-resume)
- [Gotchas](#gotchas)

## Which LangGraph package

Two packages talk to the same server. Use `@assistant-ui/react-langchain` (this page) for a new app. Use [`@assistant-ui/react-langgraph`](./langgraph.md) only when the app needs something that exists only there:

- a `stream` function you write yourself, for example because the events come through your own endpoint;
- sending more messages while a run is in progress (`unstable_enableMessageQueue`);
- edits to the graph state that wait and go out with the next user message (`useLangGraphSetState`);
- a controlled `threadId` option, for example from the URL.

An app that already uses one of the two stays on it. Do not install both.

## Install

```bash
npx assistant-ui@latest create my-app -t langchain --force
```

That scaffolds the Next.js app, a small graph and a proxy route. In an existing app:

```bash
npm install @assistant-ui/react @assistant-ui/react-langchain @langchain/react @langchain/core @langchain/langgraph-sdk
```

`@langchain/react` must be 2.1 or a later 2.x. The graph state needs a `messages` key; for another key pass `messagesKey`.

## Minimal wiring

The server, here in TypeScript (`npm install @langchain/langgraph @langchain/anthropic` and `npm install -D @langchain/langgraph-cli`):

```ts title="backend/agent.ts"
import { ChatAnthropic } from "@langchain/anthropic";
import { MessagesAnnotation, StateGraph } from "@langchain/langgraph";

const model = new ChatAnthropic({ model: "claude-sonnet-5", streaming: true });

export const graph = new StateGraph(MessagesAnnotation)
  .addNode("agent", async (state) => ({
    messages: [await model.invoke(state.messages)],
  }))
  .addEdge("__start__", "agent")
  .addEdge("agent", "__end__")
  .compile();
```

```json title="langgraph.json"
{
  "node_version": "22",
  "dependencies": ["."],
  "graphs": { "agent": "./backend/agent.ts:graph" },
  "env": ".env.local"
}
```

Put `ANTHROPIC_API_KEY` in `.env.local` and start the server with `npx langgraphjs dev`. It listens on `http://localhost:2024`. The key under `graphs` is the `assistantId`.

The client:

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useStreamRuntime } from "@assistant-ui/react-langchain";
import { Client } from "@langchain/langgraph-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const apiUrl =
  process.env.NEXT_PUBLIC_LANGGRAPH_API_URL ??
  (typeof window === "undefined"
    ? undefined
    : new URL("/api/langgraph", window.location.origin).href);

export function Assistant() {
  const runtime = useStreamRuntime({
    assistantId: "agent",
    apiUrl,
    create: async () => {
      const client = new Client(apiUrl ? { apiUrl } : {});
      const { thread_id } = await client.threads.create();
      return { externalId: thread_id };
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

For local work set `NEXT_PUBLIC_LANGGRAPH_API_URL=http://localhost:2024`. Leave it unset in production so requests go to the proxy below. The URL must be absolute, because the SDK rejects a bare `/api` path.

`create` tells the runtime the id of the LangGraph thread. One conversation works without it, but a thread opened from Assistant Cloud then shows no messages.

## Production proxy

A LangSmith deployment needs an API key, which must stay on the server. With that key every thread of the deployment is readable, so the route has to check the user and the owner of each thread. This route covers what the runtime calls, plus the calls of a thread list. `getUserId` is your session lookup.

```ts title="app/api/langgraph/[...path]/route.ts"
import { Client } from "@langchain/langgraph-sdk";
import { getUserId } from "@/lib/auth";

const apiUrl = process.env.LANGGRAPH_API_URL ?? "http://localhost:2024";
const apiKey = process.env.LANGCHAIN_API_KEY;
const client = new Client({ apiUrl, ...(apiKey && { apiKey }) });

const id = "[a-zA-Z0-9_-]+";
const allowed: Record<string, RegExp> = {
  GET: new RegExp(
    `^(info|threads/${id}(/(state|stream|runs|runs/${id}|runs/${id}/stream))?)$`,
  ),
  POST: new RegExp(
    `^(threads|threads/search|threads/${id}/(history|runs|runs/stream|runs/${id}/cancel))$`,
  ),
  PATCH: new RegExp(`^threads/${id}$`),
  DELETE: new RegExp(`^threads/${id}$`),
};

async function proxy(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const userId = await getUserId(req);
  if (!userId) return new Response(null, { status: 401 });

  const path = (await params).path.join("/");
  if (!allowed[req.method]?.test(path))
    return new Response(null, { status: 404 });

  const isCollection = path === "threads" || path === "threads/search";
  if (path.startsWith("threads/") && !isCollection) {
    const thread = await client.threads
      .get(path.split("/")[1]!)
      .catch(() => null);
    if (thread?.metadata?.user_id !== userId)
      return new Response(null, { status: 404 });
  }

  let body = req.method === "GET" ? undefined : await req.text();
  if (isCollection || req.method === "PATCH") {
    const {
      thread_id: _id,
      if_exists: _exists,
      ...json
    } = JSON.parse(body || "{}");
    body = JSON.stringify({
      ...json,
      metadata: { ...json.metadata, user_id: userId },
    });
  }

  const headers = new Headers();
  for (const name of ["accept", "content-type", "last-event-id"]) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (apiKey) headers.set("x-api-key", apiKey);

  const upstream = await fetch(`${apiUrl}/${path}${new URL(req.url).search}`, {
    method: req.method,
    headers,
    redirect: "manual",
    signal: req.signal,
    ...(body && { body }),
  });

  // The SDK reads the run id from Content-Location, so keep the other headers.
  const responseHeaders = new Headers(upstream.headers);
  for (const name of [
    "content-encoding",
    "content-length",
    "transfer-encoding",
    "set-cookie",
  ])
    responseHeaders.delete(name);
  responseHeaders.set("cache-control", "no-store");
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE };
```

Threads created without `user_id` in their metadata stay hidden from this route. Tag existing ones once with `client.threads.update(threadId, { metadata: { user_id } })` from a server script.

## Threads and history

The messages of the open thread come from the server's thread state, so there is no history adapter to write. The list of threads is a separate choice:

- **Nothing passed:** the list lives in memory and is empty after a reload.
- **`unstable_threadListAdapter`:** the list comes from LangGraph itself. `cloud`, `create` and `delete` are then ignored.
- **`cloud`:** Assistant Cloud keeps the list and titles, LangGraph keeps the messages. Keep passing `create`, or an opened thread has no LangGraph id and shows no history. `delete` receives the cloud thread id: read `external_id` with `cloud.threads.get(id)` to find the LangGraph thread. See [cloud persistence](../../cloud/references/persistence.md).

The adapter is the same for both packages and is written out in [LangGraph threads as the list](./langgraph.md#langgraph-threads-as-the-list). Create it once, at module scope or in `useState`, because a new object on every render reloads the list. An `unstable_` option can change in any release.

`useStream`'s own `threadId` option has no effect here, because the runtime sets it from the open thread. Switch with `aui.threads.switchToThread(id)`, and follow the open thread with `onThreadIdChange`.

Edit and Regenerate need no option. The runtime finds the checkpoint to fork from in the thread's history. They do nothing when it finds none, for example when the backend keeps no checkpoints.

## Approvals and interrupts

LangChain's human-in-the-loop middleware pauses before a gated tool runs. The runtime shows that review as a tool approval, so the stock `Thread` renders Allow and Deny on the tool call. Nothing is needed on the client:

```python title="agent.py"
from langchain.agents import create_agent
from langchain.agents.middleware import HumanInTheLoopMiddleware
from langchain.tools import tool


@tool
def delete_file(path: str) -> str:
    """Delete the file at `path`."""
    return f"Deleted {path}"


graph = create_agent(
    model="openai:gpt-6-luna",
    tools=[delete_file],
    middleware=[HumanInTheLoopMiddleware(interrupt_on={"delete_file": True})],
)
```

Allow sends `{ type: "approve" }`. Deny sends `{ type: "reject", message }`, where `message` is the reason if the UI collected one. When one turn gates several calls, the run resumes once every call has an answer.

The review does not become an approval, and stays with the hooks below, when:

- more than one interrupt is pending;
- a gated tool does not allow both `approve` and `reject` (or uses `interrupt_mode="per_call"`);
- the interrupt was raised by your own `interrupt()` call.

An `edit` decision, where the reviewer changes the arguments, also goes through the hooks.

```tsx title="components/interrupt-prompt.tsx"
"use client";

import {
  useLangChainInterrupts,
  useLangChainRespondAll,
} from "@assistant-ui/react-langchain";

type Confirm = { kind: "confirm"; question: string };

export function InterruptPrompt() {
  const interrupts = useLangChainInterrupts();
  const respondAll = useLangChainRespondAll();
  // The graph calls interrupt({ kind: "confirm", question: "..." }).
  const open = interrupts.filter(
    (interrupt) => (interrupt.value as Confirm | null)?.kind === "confirm",
  );
  if (open.length === 0) return null;

  const answer = (approved: boolean) =>
    respondAll(
      Object.fromEntries(
        open.flatMap(({ id }) => (id ? [[id, { approved }]] : [])),
      ),
    );

  return (
    <div>
      {open.map((interrupt) => (
        <p key={interrupt.id}>{(interrupt.value as Confirm).question}</p>
      ))}
      <button onClick={() => answer(true)}>Approve</button>
      <button onClick={() => answer(false)}>Reject</button>
    </div>
  );
}
```

The value you send is what `interrupt()` returns in the graph. For a single interrupt, `useLangChainRespond()` takes the value directly. Several `respond` calls cannot answer several interrupts, because the first one already starts a run. `useLangChainInterrupts` also lists a review that the approval buttons already cover, so render only the values you recognize, as the `kind` check does here.

## Agent state

```tsx title="components/todo-list.tsx"
"use client";

import {
  useLangChainState,
  useLangChainSubmit,
} from "@assistant-ui/react-langchain";

type Todo = { id: string; title: string; done: boolean };

export function TodoList() {
  const todos = useLangChainState<Todo[]>("todos", []);
  const submit = useLangChainSubmit();
  return (
    <section>
      <ul>
        {todos.map((todo) => (
          <li key={todo.id}>
            {todo.done ? "Done: " : "Open: "}
            {todo.title}
          </li>
        ))}
      </ul>
      <button onClick={() => submit({ todos: [] })}>Clear</button>
    </section>
  );
}
```

`useLangChainState(key)` updates as the run streams. `useLangChainSubmit()` writes state by starting a run with that input right away. `useLangChainError()` returns the last run or load error.

## Tools and generated UI

The runtime never sends tool definitions to the graph, so the graph has to know every tool.

- **A tool the graph runs:** register only a renderer, with `type: "backend"` and `render`, under the same name. See [tool UI](../../tools/references/tool-ui.md).
- **A tool the browser runs, or one that waits for a form:** bind the tool in the graph and end the run when the model calls it. A registered `execute`, or `addResult` from the renderer, sends the result back as a `tool` message and starts the next run. Its content is `JSON.stringify(result)`.
- **Subagents:** the transcript of each `task` call that the main graph starts is attached to that tool call. See [multi-agent](../../tools/references/multi-agent.md).
- **`push_ui_message`:** each UI message becomes a data part on its assistant message. Register `makeAssistantDataUI({ name, render })` under the UI message's name and mount it inside the provider. The state key defaults to `ui`; change it with `uiStateKey`.

## Attachments, run config, cancel and resume

- Pass an attachment adapter as `adapters: { attachments }`. Images go out as `image_url` blocks and other files as `file` blocks with `mime_type`, so the model has to accept them.
- `runConfig.custom` on a message arrives in the graph as `config.configurable`. Results and interrupt answers reuse the config of the run they belong to until the page reloads.
- Stop is on by default and also cancels the run on the server. `unstable_allowCancellation: false` removes it.
- Opening a thread after a reload loads its messages and follows a run that is still going. No resume code is needed.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Invalid URL` on the first request | `apiUrl` is a relative path | Build an absolute URL from `window.location.origin` |
| 404 from the proxy | The path is not on its allow list, or the thread has no `user_id` | Compare the path with the list; tag old threads |
| Enter does nothing while a run streams | This runtime has no composer queue | Use `react-langgraph` with `unstable_enableMessageQueue` |
| Allow and Deny are missing | One of the cases listed under [Approvals and interrupts](#approvals-and-interrupts) | Answer with the interrupt hooks |
| The graph resumes before every browser tool has answered | Each client tool result starts its own run | Let the model call one such tool at a time, or use `react-langgraph`, which waits for all of them |

Docs: https://www.assistant-ui.com/docs/runtimes/langchain
