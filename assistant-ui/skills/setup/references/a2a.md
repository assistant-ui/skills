# A2A

`@assistant-ui/react-a2a` is a browser client for the Agent2Agent protocol, version 1.0. Use it when an agent you want to chat with is published over A2A. If you write the backend only for this chat, a protocol with tool calls, such as [AG-UI](./ag-ui.md) or the [AI SDK](./ai-sdk.md), gives the UI more to show: A2A has tasks, status messages and artifacts, and no tool calls.

## Install and wiring

```bash
npm install @assistant-ui/react @assistant-ui/react-a2a
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useA2ARuntime } from "@assistant-ui/react-a2a";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useA2ARuntime({
    baseUrl: process.env.NEXT_PUBLIC_A2A_URL ?? "http://localhost:9999",
    onError: (error) => console.error(error),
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

The agent has to serve the **HTTP+JSON (REST)** binding, because the runtime calls these paths. A server that offers only JSON-RPC or gRPC does not work.

| Request | Path |
| --- | --- |
| Agent card, read once | `GET {baseUrl}/.well-known/agent-card.json` |
| A message, streamed | `POST {baseUrl}{basePath}/message:stream` |
| A message when the card says `capabilities.streaming: false` | `POST {baseUrl}{basePath}/message:send` |
| Stop | `POST {baseUrl}{basePath}/tasks/{id}:cancel` |

Set `basePath` (for example `"/v1"`) if the API is mounted below `baseUrl`; the card is still read from `baseUrl` itself. `tenant` adds a path segment after it. `headers` takes an object or an async function, which runs before every request, so it can refresh a token.

A server with the official SDK (`npm install @a2a-js/sdk express`):

```ts title="server.ts"
import { randomUUID } from "node:crypto";
import {
  AGENT_CARD_PATH,
  AgentCard,
  Task,
  TaskStatusUpdateEvent,
} from "@a2a-js/sdk";
import {
  AgentEvent,
  DefaultRequestHandler,
  InMemoryTaskStore,
  type AgentExecutor,
} from "@a2a-js/sdk/server";
import {
  agentCardHandler,
  restHandler,
  UserBuilder,
} from "@a2a-js/sdk/server/express";
import express from "express";
import { streamAnswer } from "./answer.ts"; // yields text deltas from your model

const running = new Map<string, AbortController>();

const executor: AgentExecutor = {
  async execute({ taskId, contextId, userMessage }, bus) {
    const controller = new AbortController();
    running.set(taskId, controller);
    const update = (state: string, text?: string) =>
      bus.publish(
        AgentEvent.statusUpdate(
          TaskStatusUpdateEvent.fromJSON({
            taskId,
            contextId,
            status: {
              state,
              ...(text !== undefined && {
                message: {
                  messageId: randomUUID(),
                  role: "ROLE_AGENT",
                  parts: [{ text }],
                },
              }),
            },
          }),
        ),
      );

    // The first event of every turn has to be the task.
    bus.publish(
      AgentEvent.task(
        Task.fromJSON({
          id: taskId,
          contextId,
          status: { state: "TASK_STATE_WORKING" },
        }),
      ),
    );

    const question = userMessage.parts
      .map(({ content }) => (content?.$case === "text" ? content.value : ""))
      .join("");
    let answer = "";
    for await (const delta of streamAnswer(question, controller.signal)) {
      answer += delta;
      update("TASK_STATE_WORKING", answer);
    }
    running.delete(taskId);
    if (!controller.signal.aborted) update("TASK_STATE_COMPLETED", answer);
    bus.finished();
  },
  async cancelTask(taskId, bus) {
    running.get(taskId)?.abort();
    bus.publish(
      AgentEvent.statusUpdate(
        TaskStatusUpdateEvent.fromJSON({
          taskId,
          status: { state: "TASK_STATE_CANCELED" },
        }),
      ),
    );
    bus.finished();
  },
};

const card = AgentCard.fromJSON({
  name: "My agent",
  description: "Answers questions",
  version: "1.0.0",
  supportedInterfaces: [
    {
      url: "http://localhost:9999",
      protocolBinding: "HTTP+JSON",
      protocolVersion: "1.0",
    },
  ],
  capabilities: { streaming: true },
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/plain"],
  skills: [],
});

const requestHandler = new DefaultRequestHandler(
  card,
  new InMemoryTaskStore(),
  executor,
);

const app = express();
app.use((req, res, next) => {
  res.set({
    "Access-Control-Allow-Origin": "http://localhost:3000",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, A2A-Version, A2A-Extensions",
    "Access-Control-Allow-Methods": "GET, POST, DELETE",
  });
  if (req.method === "OPTIONS") res.sendStatus(204);
  else next();
});
app.use(
  `/${AGENT_CARD_PATH}`,
  agentCardHandler({ agentCardProvider: requestHandler }),
);
app.use(
  restHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }),
);
app.listen(9999);
```

The browser calls the agent directly, so the server needs the CORS headers above, with every header you send listed. When the agent needs a secret, put a proxy route of your own in between and point `baseUrl` at it.

## What the thread shows

The text of the assistant message is the latest agent `message`, or the `message` inside the latest task status. **Each one replaces the text before it.** A server that streams tokens has to send the whole text so far every time, as the server above does.

Artifacts are not part of the text. An agent that returns its answer only as an artifact leaves an empty message, so render artifacts yourself:

```tsx title="components/a2a-artifacts.tsx"
"use client";

import { useA2AArtifacts, useA2ATask } from "@assistant-ui/react-a2a";
import { safeHref } from "@/components/assistant-ui/utils/href";

export function A2AArtifacts() {
  const task = useA2ATask();
  const artifacts = useA2AArtifacts();
  return (
    <aside>
      {task && <p>Task: {task.status.state}</p>}
      {artifacts.map((artifact) => (
        <section key={artifact.artifactId}>
          <h3>{artifact.name ?? artifact.artifactId}</h3>
          {artifact.parts.map((part, i) =>
            part.text !== undefined ? (
              <pre key={i}>{part.text}</pre>
            ) : part.url !== undefined ? (
              <a key={i} href={safeHref(part.url)}>
                {part.filename ?? part.url}
              </a>
            ) : (
              <pre key={i}>{JSON.stringify(part.data, null, 2)}</pre>
            ),
          )}
        </section>
      ))}
    </aside>
  );
}
```

`useA2AArtifacts` covers the current run and empties when the next one starts. Older ones stay on their message under `metadata.custom.a2a.artifacts`, without inline file bytes. `onArtifactComplete` fires when an artifact's last chunk arrives. `useA2AAgentCard()` returns the card, for a header with the agent's name and skills.

A2UI operations in data parts render as generated UI. See [A2UI and OpenUI](../../generative-ui/references/a2ui-openui.md).

## Task states

| State | In the thread |
| --- | --- |
| `submitted`, `working` | Running |
| `completed` | Complete |
| `failed`, `rejected` | Incomplete with an error |
| `canceled` | Incomplete, cancelled |
| `input_required`, `auth_required` | Requires action; the composer stays usable |

There is no approval card. When a task asks for input, the agent's question is the message text and the next user message continues the same task. For `auth_required`, watch `useA2ATask()`, run your sign-in, then send a message.

## Context, history and threads

The agent keeps the conversation under a `contextId`. The runtime learns it from the first response and sends it with every later message. Only the new message goes over the wire, so the agent never sees text that exists only in the browser.

- **Reload:** pass a stored `contextId` so the agent continues the same conversation, and `adapters.history` so the user sees it. One without the other gives an agent that forgot, or an empty screen. Read the id from `useA2ATask()?.contextId`. The history contract is in [runtime adapters](../../runtime/references/adapters.md). Give it an `update` method, or the question of a paused task is not stored.
- **Several threads:** pass `adapters.threadList` with `threadId`, `onSwitchToNewThread` and `onSwitchToThread`, which returns `{ messages }`. Change the `contextId` option together with the thread, because a switch resets the context to that option.
- **Edit and Regenerate** work in the UI, but A2A cannot rewind a context. The agent gets the message again and still remembers the replaced turn.
- **Rejoin:** a run is not picked up after a reload. `A2AClient.subscribeToTask(id)` and `getTask(id)` are there for your own code.

Attachments go out as parts: base64 files as `raw` and links as `url`, with `mediaType` and `filename`. Pass `adapters: { attachments }`.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| 404 on `/message:stream` | The server has only the JSON-RPC binding, or `basePath` is missing | Mount the REST handler; set `basePath` |
| Only the last few words of the reply remain | Status messages carry deltas | Send the accumulated text |
| The reply is empty but the task completed | The answer is in an artifact | Render `useA2AArtifacts()`, or also send a status message |
| `Too many re-renders` | `client: new A2AClient(...)` is created in the component body | Create it at module scope, in `useState`, or pass `baseUrl` |
| `A2A message stream ended without any events` | The server closed the stream or sent frames of another protocol version | Serve protocol version 1.0 |

Docs: https://www.assistant-ui.com/docs/runtimes/a2a/overview
