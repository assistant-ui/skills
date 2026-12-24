# AG-UI

`@assistant-ui/react-ag-ui` connects any backend that speaks the AG-UI protocol: CopilotKit, Pydantic AI, Mastra, LangGraph through its AG-UI adapter, or a server of your own that streams AG-UI events. Use it when the agent framework offers an AG-UI endpoint and has no assistant-ui adapter of its own. Compared with A2A, AG-UI also carries tool calls, tools that run in the browser, and shared state.

## Contents

- [Install and wiring](#install-and-wiring)
- [What the agent receives](#what-the-agent-receives)
- [Tools](#tools)
- [Approvals and interrupts](#approvals-and-interrupts)
- [Agent state](#agent-state)
- [Threads, history and rejoining a run](#threads-history-and-rejoining-a-run)
- [Custom events and subagents](#custom-events-and-subagents)
- [Other options](#other-options)
- [Gotchas](#gotchas)

## Install and wiring

```bash
npm install @assistant-ui/react @assistant-ui/react-ag-ui @ag-ui/client zod
```

`@ag-ui/client` has to be a 1.x version and `zod` a 4.x version.

A server with Pydantic AI (`pip install 'pydantic-ai-slim[ag-ui,openai]' uvicorn`), started with `uvicorn server:app --port 8000`:

```python title="server.py"
from pydantic_ai import Agent
from pydantic_ai.ui.ag_ui import AGUIAdapter
from starlette.applications import Starlette
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

agent = Agent("openai-responses:gpt-6-luna", instructions="Be concise.")


async def run_agent(request: Request) -> Response:
    return await AGUIAdapter.dispatch_request(request, agent=agent)


app = CORSMiddleware(
    Starlette(routes=[Route("/agent", run_agent, methods=["POST"])]),
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST"],
    allow_headers=["Content-Type", "Authorization"],
)
```

More on Pydantic AI, including runs that survive a closed tab, is in [agent SDKs](./agent-sdks.md#pydantic-ai).

```tsx title="app/assistant.tsx"
"use client";

import { useState } from "react";
import { HttpAgent } from "@ag-ui/client";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAgUiRuntime } from "@assistant-ui/react-ag-ui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const [agent] = useState(
    () => new HttpAgent({ url: "http://localhost:8000/agent" }),
  );
  const runtime = useAgUiRuntime({
    agent,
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

Keep one agent instance for the whole session. For authentication pass `headers` to `HttpAgent`, and assign `agent.headers` when the token changes. The server has to allow those headers through CORS and check them.

## What the agent receives

Each run posts one `RunAgentInput`:

| Field | Content |
| --- | --- |
| `messages` | The whole thread |
| `tools` | The frontend and human tools registered in the browser |
| `context` | The system instructions as an entry with `description: "system"`, then the entries from `getRunContext` |
| `state` | The shared state, `{}` at first |
| `forwardedProps` | Model settings, and the message's `runConfig.custom` as `runConfig` |
| `resume` | Answers to interrupts, only on a run that continues one |

Instructions set with assistant-ui arrive as `context`, not as a system message. An agent that ignores `context` ignores them. Everything here comes from the browser, so the server must not use it for authorization.

## Tools

- **Tools of the agent:** register a toolkit entry with the same name, `type: "backend"` and `render`, to draw them. See [tool UI](../../tools/references/tool-ui.md).
- **Tools of the browser:** register them with a schema and `execute`. They are sent as `tools`, the agent calls them, and the result starts the next run by itself. `execute` runs after the run ends, because only then is it known that no approval holds the call.

```tsx title="app/toolkit.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";

export const toolkit = defineToolkit({
  copy_to_clipboard: {
    type: "frontend",
    description: "Copy text to the user's clipboard.",
    parameters: z.object({ text: z.string() }),
    execute: async ({ text }) => {
      await navigator.clipboard.writeText(text);
      return { copied: true };
    },
    renderText: { running: "Copying", complete: "Copied to clipboard" },
  },
});
```

Register it on the provider with `config={AuiConfig({ tools: Tools({ toolkit }) })}`. If the user sends a new message while a browser tool still waits, the open calls are answered with an error. `autoCancelPendingToolCalls: false` turns that off.

## Approvals and interrupts

An agent pauses by ending a run with an interrupt:

```json
{
  "type": "RUN_FINISHED",
  "threadId": "thread_1",
  "runId": "run_1",
  "outcome": {
    "type": "interrupt",
    "interrupts": [
      {
        "id": "int_1",
        "reason": "tool_call",
        "toolCallId": "call_1",
        "message": "Delete report.pdf?"
      }
    ]
  }
}
```

With `reason: "tool_call"` and the id of a call in the thread, the stock `Thread` renders Allow and Deny on that call. The next run carries `resume: [{ interruptId, status: "resolved", payload: { approved, reason? } }]`. A denial is also `resolved`, with `approved: false`.

It stays with the hooks when any interrupt of the run has another reason, names no visible call, or has a `responseSchema` that needs more than `approved` and `reason`:

```tsx title="components/interrupts.tsx"
"use client";

import {
  useAgUiInterrupts,
  useAgUiSubmitInterruptResponses,
} from "@assistant-ui/react-ag-ui";

export function Interrupts() {
  const interrupts = useAgUiInterrupts();
  const submit = useAgUiSubmitInterruptResponses();
  const open = interrupts.filter(({ reason }) => reason === "confirmation");
  if (open.length === 0 || open.length !== interrupts.length) return null;

  const answer = (approved: boolean) =>
    submit(
      open.map(({ id }) => ({
        interruptId: id,
        status: "resolved",
        payload: { approved },
      })),
    );

  return (
    <div>
      {open.map(({ id, message }) => (
        <p key={id}>{message}</p>
      ))}
      <button onClick={() => answer(true)}>Confirm</button>
      <button onClick={() => answer(false)}>Reject</button>
    </div>
  );
}
```

One `submit` has to answer every open interrupt. While one is open, a normal message is refused. To let the user move on instead, call `useAgUiSteerAway()` with the new text: it cancels the open interrupts and starts a run with that message.

If approving a call shows the same request again after a reload, the server stores the thread itself and appended the transcript a second time. Set `resumeTranscript: "appended"` for such a host (Microsoft Agent Framework is one). Leave the default `"full"` for a server that rebuilds the run from `messages`.

## Agent state

```tsx title="components/research-topic.tsx"
"use client";

import { useAgUiSetState, useAgUiState } from "@assistant-ui/react-ag-ui";

type Research = { topic: string; sources: string[] };

export function ResearchTopic() {
  const state = useAgUiState<Research>();
  const setState = useAgUiSetState<Research>();
  return (
    <input
      value={state?.topic ?? ""}
      onChange={(e) =>
        setState((prev) => ({
          sources: prev?.sources ?? [],
          topic: e.target.value,
        }))
      }
    />
  );
}
```

`STATE_SNAPSHOT` replaces the state and `STATE_DELTA` patches it, both live. A change made in the browser goes out with the next run. A run in progress does not see it.

## Threads, history and rejoining a run

Without adapters there is one thread, and a reload empties it. The server stores the AG-UI messages, and `fromAgUiMessages` turns them back into thread messages. `/api/threads` stands for your own endpoints:

```tsx title="app/assistant.tsx"
"use client";

import { useEffect, useMemo, useState } from "react";
import { HttpAgent } from "@ag-ui/client";
import {
  AssistantRuntimeProvider,
  ExportedMessageRepository,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import {
  fromAgUiMessages,
  useAgUiRuntime,
  type UseAgUiThreadListAdapter,
} from "@assistant-ui/react-ag-ui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

const loadMessages = async (threadId: string) => {
  const response = await fetch(`/api/threads/${threadId}`);
  if (response.status === 404) return ExportedMessageRepository.fromArray([]);
  const { messages } = await response.json();
  return ExportedMessageRepository.fromArray(fromAgUiMessages(messages));
};

export function Assistant({ initialThreadId }: { initialThreadId: string }) {
  const [agent] = useState(
    () =>
      new HttpAgent({
        url: "http://localhost:8000/agent",
        threadId: initialThreadId,
      }),
  );
  const [threadId, setThreadId] = useState(initialThreadId);
  const [threads, setThreads] = useState<{ id: string; title: string }[]>([]);

  useEffect(() => {
    void fetch("/api/threads")
      .then((response) => response.json())
      .then(setThreads);
  }, [threadId]);

  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      load: () => loadMessages(agent.threadId),
      // The server stores the messages of every run.
      append: async () => {},
    }),
    [agent],
  );

  const select = (id: string) => {
    agent.threadId = id;
    setThreadId(id);
  };
  const threadList: UseAgUiThreadListAdapter = {
    threadId,
    threads: threads.map((thread) => ({ status: "regular", ...thread })),
    onSwitchToNewThread: () => select(crypto.randomUUID()),
    onSwitchToThread: async (id) => {
      select(id);
      const { messages } = await loadMessages(id);
      return { messages: messages.map(({ message }) => message) };
    },
  };

  const runtime = useAgUiRuntime({ agent, adapters: { history, threadList } });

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

- `history.load` restores the first thread, and `onSwitchToThread` the others.
- An empty `append` is right only if the server stores the messages itself. Otherwise save them there.
- To restore an open interrupt, store `metadata.custom.agui.interrupts` with the assistant message.
- `adapters.threadList` is experimental and can change in any release.

Stop, a thread switch and a closed tab all end the request, and with it a run that lives inside the request. For runs that outlive the browser, the agent class implements AG-UI's `connect()`, and `load` and `onSwitchToThread` return `unstable_resume: true` while a run is active. The runtime then follows that run again, and leaving a thread only detaches. The Python package `assistant-stream` has such a server for Pydantic AI. See [durable threads](https://www.assistant-ui.com/docs/runtimes/ag-ui/durable-threads).

## Custom events and subagents

- `CUSTOM { name, value }` becomes a data part with that name. Register `makeAssistantDataUI({ name, render })` and mount it inside the provider. Without a renderer it stays hidden.
- An `ACTIVITY_SNAPSHOT` becomes a data part named `agui-activity/<activityType>`. The types `a2ui-surface` and `mcp-apps` render on their own path.
- `SUBAGENT_STARTED` with a `parentToolCallId` nests that subagent's messages under the tool call. See [multi-agent](../../tools/references/multi-agent.md). After a reload they come back flat.

## Other options

| Option | Default | Effect |
| --- | --- | --- |
| `showThinking` | `true` | Show `REASONING_*` events |
| `joinStrategy` | `"none"` | `"concat-content"` joins all assistant text of one run into one message |
| `unstable_enableMessageQueue` | off | Accept messages during a run and send them when it settles |
| `getRunContext` | none | Add `context` entries for each run, for example the open record |

Pass `adapters: { attachments }` for files. They go out as AG-UI content parts of the user message.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| The agent ignores the instructions | It does not read `context` | Read the entry with `description: "system"` on the server |
| `cannot start a new run while interrupts are pending` | A normal message does not cancel an open interrupt | Answer it, or use `useAgUiSteerAway()` |
| One reply shows as several messages | The agent uses a new message id per step | `joinStrategy: "concat-content"` |
| A switched thread sends the old thread id | A new agent was created, or `threadId` was not changed | Keep one agent and set `agent.threadId` first |
| Requests fail only in the browser | CORS on the agent server | Allow your origin and the headers you send |

Docs: https://www.assistant-ui.com/docs/runtimes/ag-ui/overview
