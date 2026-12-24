# Assistant Transport

The server owns a JSON state, and the browser mirrors it. The browser posts commands, the server streams changes to the state, and a converter in the browser turns the state into messages.

Contents: [Backend](#backend) | [Frontend](#frontend) | [Request body](#request-body) | [State operations](#state-operations) | [Frontend tools](#frontend-tools) | [Editing](#editing) | [Custom commands](#custom-commands) | [Reading the state](#reading-the-state) | [Threads and stored state](#threads-and-stored-state) | [Resume after a reload](#resume-after-a-reload) | [Errors and Stop](#errors-and-stop) | [What it does not do](#what-it-does-not-do)

## Backend

The Python package records your changes to `controller.state` as operations, so Python is the shortest way to write this endpoint. `run_agent` is your own code.

```python title="main.py"
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from assistant_stream import RunController, create_run
from assistant_stream.serialization import AssistantTransportResponse

from agent import run_agent

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST"],
    allow_headers=["*"],
)


class AddMessage(BaseModel):
    type: Literal["add-message"]
    message: dict[str, Any]
    parentId: str | None = None
    sourceId: str | None = None


class AddToolResult(BaseModel):
    type: Literal["add-tool-result"]
    toolCallId: str
    toolName: str
    result: Any
    isError: bool = False


class AssistantRequest(BaseModel):
    commands: list[AddMessage | AddToolResult]
    state: dict[str, Any] | None = None
    system: str | None = None
    tools: dict[str, Any] | None = None
    threadId: str | None = None


def apply_command(state: Any, command: AddMessage | AddToolResult) -> None:
    if isinstance(command, AddMessage):
        state["messages"].append(command.message)
        return
    for message in state["messages"]:
        for part in message["parts"]:
            if part.get("toolCallId") == command.toolCallId:
                part["result"] = command.result
                part["isError"] = command.isError


@app.post("/assistant")
async def assistant(request: AssistantRequest) -> AssistantTransportResponse:
    async def run(controller: RunController) -> None:
        if controller.state is None:
            controller.state = {}
        controller.state.setdefault("messages", [])
        for command in request.commands:
            apply_command(controller.state, command)

        controller.state["messages"].append(
            {
                "id": f"msg_{uuid4().hex}",
                "role": "assistant",
                "parts": [{"type": "text", "text": ""}],
            }
        )
        reply = controller.state["messages"][-1]["parts"][0]
        async for delta in run_agent(request):
            reply["text"] += delta

    return AssistantTransportResponse(create_run(run, state=request.state))
```

- Apply all commands first, in order. One request can carry several.
- Put the user message into the state in the first write, with the id it came with. The browser shows its own copy only until the first state change arrives.
- `commands` must list every command type you use. FastAPI answers 422 to one it does not know.
- `request.state` comes from the browser. Treat it as user input, or load the state yourself, see [Threads and stored state](#threads-and-stored-state).

The same endpoint in TypeScript writes the operations by hand:

```ts title="app/api/assistant/route.ts"
import {
  AssistantStream,
  AssistantTransportEncoder,
  createAssistantStream,
  type AssistantTransportStateOperation,
} from "assistant-stream";
import { applyCommands, runAgent } from "@/lib/agent";

export async function POST(req: Request) {
  const { state, commands } = await req.json();
  const next = applyCommands(state, commands);
  const index = String(next.messages.length);

  const stream = createAssistantStream(async (controller) => {
    const emit = (...operations: AssistantTransportStateOperation[]) =>
      controller.enqueue({ type: "update-state", path: [], operations });

    emit(
      { type: "set", path: [], value: next },
      {
        type: "set",
        path: ["messages", index],
        value: {
          id: crypto.randomUUID(),
          role: "assistant",
          parts: [{ type: "text", text: "" }],
        },
      },
    );
    for await (const delta of runAgent(next, req.signal)) {
      emit({
        type: "append-text",
        path: ["messages", index, "parts", "0", "text"],
        value: delta,
      });
    }
  });

  return AssistantStream.toResponse(stream, new AssistantTransportEncoder());
}
```

## Frontend

```tsx title="app/runtime-provider.tsx"
"use client";

import type { ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  unstable_createMessageConverter as createMessageConverter,
  useAssistantTransportRuntime,
  type AssistantTransportConnectionMetadata,
  type ThreadMessageLike,
} from "@assistant-ui/react";

type AgentPart =
  | { type: "text"; text: string }
  | { type: "image"; image: string }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      argsText: string;
      result?: unknown;
      isError?: boolean;
    };

type AgentMessage = {
  id: string;
  role: "user" | "assistant";
  parts: AgentPart[];
};

export type AgentState = { messages: AgentMessage[] };

const messageConverter = createMessageConverter(
  (message: AgentMessage): ThreadMessageLike => ({
    id: message.id,
    role: message.role,
    content: message.parts,
  }),
);

const converter = (
  state: AgentState,
  { pendingCommands, isSending }: AssistantTransportConnectionMetadata,
) => {
  const pending = pendingCommands.flatMap((command): AgentMessage[] =>
    command.type === "add-message" &&
    command.message.role === "user" &&
    command.message.id
      ? [
          {
            id: command.message.id,
            role: "user",
            parts: [...command.message.parts],
          },
        ]
      : [],
  );

  return {
    messages: messageConverter.toThreadMessages(
      [...state.messages, ...pending],
      isSending,
    ),
    isRunning: isSending,
  };
};

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useAssistantTransportRuntime<AgentState>({
    api: "http://localhost:8000/assistant",
    protocol: "assistant-transport",
    initialState: { messages: [] },
    converter,
    headers: {},
    onError: (error) => console.error(error),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

- `protocol` must match the server. The default is `"data-stream"`, for a server that returns `DataStreamResponse`. It is not detected from the response.
- `headers` is required, even when empty. It can be an async function, and so can `body`.
- Define the converter outside the component. A new function on every render converts everything again.
- `pendingCommands` holds what the server has not answered yet, sent or not. The command carries `parts`, not `content`, so convert it like any other message.
- For LangChain messages, pass `convertLangChainMessages` from `@assistant-ui/react-langgraph` to `createMessageConverter`.

The converter helper is an `unstable_` export, so its API can change in any release.

## Request body

| Field | Content |
| --- | --- |
| `commands` | Every command since the last request, oldest first. |
| `state` | The whole state as the browser has it. |
| `system`, `tools` | Instructions, and tool schemas keyed by name. |
| `threadId` | Id from the thread list. |
| `parentId` | Present when the request appends or edits a message. |
| `callSettings`, `config` | Model settings that the app registered. Read them here. The same fields are also copied to the top level. |

Two commands are built in:

| Command | Fields |
| --- | --- |
| `add-message` | `message: { role, id, parts }`, `parentId`, `sourceId`. Parts are `text` or `image`. |
| `add-tool-result` | `toolCallId`, `toolName`, `result`, `isError`, `artifact?`, `modelContent?` |

One request runs at a time. Commands sent meanwhile wait and go out together when it ends. `prepareSendCommandsRequest` receives the assembled body and returns the one to send, for example without `state`.

## State operations

There are two, and both address the state by a path of strings:

| Operation | Effect |
| --- | --- |
| `{ "type": "set", "path": [...], "value": ... }` | Writes a value and creates missing objects on the way. An array index equal to the length appends. A larger one is an error. |
| `{ "type": "append-text", "path": [...], "value": "..." }` | Extends the string at the path. It must already be a string. |

Nothing deletes. To remove a key or shorten a list, `set` the parent. An empty path replaces the whole state.

Real output of `AssistantTransportEncoder`:

```text
data: {"type":"update-state","path":[],"operations":[{"type":"set","path":["messages","0"],"value":{"id":"m1","role":"assistant","parts":[{"type":"text","text":"Hel"}]}}]}

data: {"type":"update-state","path":[],"operations":[{"type":"append-text","path":["messages","0","parts","0","text"],"value":"lo"}]}

data: [DONE]

```

The body is server-sent events with JSON chunks and a final `[DONE]`, which the decoder requires. `DataStreamEncoder` carries the same operations as `aui-state:[...]` lines. The runtime reads only the state from the stream. Text parts that you append to the controller are not shown, so write everything visible into the state.

## Frontend tools

Register tools with `AuiConfig({ tools: Tools({ toolkit }) })` on the provider, as with every runtime. When the converted messages contain a tool call whose `argsText` is complete JSON and that has no result, the runtime runs `execute` and posts an `add-tool-result` command. Write the result into the state and continue the agent, as `apply_command` above does.

A tool that asks the user works the same way through `addResult`. The runtime has no approval callback, so `respondToApproval` throws. For an approval, use a human tool or a custom command.

## Editing

Set `capabilities: { edit: true }`. An edit arrives as an `add-message` whose `sourceId` names the replaced message and whose `parentId` names the message before it. Cut the list after the parent, then append:

```python
def add_message(state, command):
    messages = list(state["messages"])
    if command.parentId is None:
        state["messages"] = []
    else:
        for index, message in enumerate(messages):
            if message["id"] == command.parentId:
                state["messages"] = messages[: index + 1]
                break
    state["messages"].append(command.message)
```

This version also handles a normal new message, whose parent is the last one. The copy with `list()` is needed, because `controller.state` does not support slices.

## Custom commands

Declare the command, send it, and add a model for it to the server's `commands` union.

```ts title="assistant.config.ts"
import "@assistant-ui/react";

declare module "@assistant-ui/react" {
  namespace Assistant {
    interface Commands {
      setTopic: { type: "set-topic"; topic: string };
    }
    interface ExternalState {
      agent: { messages: { id: string }[]; topic?: string };
    }
  }
}
```

```tsx title="components/topic-button.tsx"
"use client";

import { useAssistantTransportSendCommand } from "@assistant-ui/react";

export function TopicButton({ topic }: { topic: string }) {
  const sendCommand = useAssistantTransportSendCommand();
  return (
    <button
      type="button"
      onClick={() => sendCommand({ type: "set-topic", topic })}
    >
      {topic}
    </button>
  );
}
```

A custom command starts a request like a message does. If it only changes state, return without calling the model.

## Reading the state

`useAssistantTransportState(selector)` returns a part of the agent state in any component below the provider. It throws `The current thread is not backed by the useAssistantTransportRuntime runtime.` until the thread has mounted, which includes the first render and server rendering. Outside of a message, render the component only after loading:

```tsx title="components/topic.tsx"
"use client";

import { useAssistantTransportState, useAuiState } from "@assistant-ui/react";

function TopicLabel() {
  const topic = useAssistantTransportState((state) => state.topic);
  return <p>{topic ?? "No topic"}</p>;
}

export function Topic() {
  const isLoading = useAuiState((s) => s.thread.isLoading);
  return isLoading ? null : <TopicLabel />;
}
```

## Threads and stored state

Without more setup, threads live in memory and `threadId` is a local id that changes on every reload. Pass `cloud` to back the thread list with Assistant Cloud, and `threadId` is stable. On Next.js, setting `NEXT_PUBLIC_ASSISTANT_BASE_URL` turns that on even without the option.

Neither restores the agent state: a reopened thread starts from `initialState`. Store the state on the server by `threadId`, and load it when the thread opens. The browser sends that id, so the state route, the run route and the resume route must each check that the thread belongs to the signed-in user, and answer 404 otherwise.

```tsx title="components/load-thread-state.tsx"
"use client";

import { useEffect } from "react";
import { useAui, useAuiState } from "@assistant-ui/react";

export function LoadThreadState() {
  const aui = useAui();
  const isLoading = useAuiState((s) => s.thread.isLoading);
  const threadId = useAuiState((s) => s.threadListItem.remoteId);

  useEffect(() => {
    if (isLoading || !threadId) return;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch(`/api/threads/${threadId}/state`, {
        signal: controller.signal,
      });
      if (!response.ok) return;
      const state = await response.json();
      const thread = aui.thread.getState();
      if (thread.messages.length > 0 || thread.isRunning) return;
      aui.thread.importExternalState(state);
    })().catch(() => {});
    return () => controller.abort();
  }, [aui, isLoading, threadId]);

  return null;
}
```

The check before `importExternalState` matters: a new thread gets its `remoteId` during its first run, and a late load would overwrite that run. Once the server holds the state, drop `state` from the request with `prepareSendCommandsRequest`, and begin each run by setting the whole stored state.

## Resume after a reload

Set `resumeApi` and call `aui.thread.resumeRun({ parentId })` when your server says that a run is active. The runtime posts an empty `commands` list there and applies the stream it gets back.

The replayed operations must apply to a known state. The simplest way is to start every run with a `set` of the whole state, as the TypeScript route above does and `controller.state = state` does in Python. The replay then works from any starting point, and the endpoint can serve the stored bytes of a [resumable stream](./resumable.md). [python](./python.md#resumable-streams) has the matching server.

```tsx title="components/resume-active-run.tsx"
"use client";

import { useEffect, useRef } from "react";
import { useAui, useAuiState } from "@assistant-ui/react";

// The server that also serves `api` and `resumeApi`.
const API_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "";

export function ResumeActiveRun({ sessionId }: { sessionId: string }) {
  const aui = useAui();
  const isLoading = useAuiState((s) => s.thread.isLoading);
  const started = useRef(false);

  useEffect(() => {
    if (isLoading || started.current) return;
    started.current = true;
    void fetch(`${API_URL}/api/runs/${sessionId}`).then((response) => {
      if (!response.ok) return;
      const parentId = aui.thread.getState().messages.at(-1)?.id ?? null;
      aui.thread.resumeRun({ parentId });
    });
  }, [aui, isLoading, sessionId]);

  return null;
}
```

- A resume does not create a thread, so `threadId` is missing when the thread was never initialized. Send your own session id in `body` if you do not use a persistent thread list.
- A 404 from `resumeApi` counts as a failed request and calls `onError`, so ask first.
- If the server cannot start from a full state, `resumeStateApi` is a second endpoint. It receives `{ threadId }` and returns `{ runId, state }`, the state the run started from, or 204 when no run is active. The resume request then carries that `runId` and no `state`.

## Errors and Stop

- `onError(error, { commands, updateState })` receives the commands the server had not confirmed yet. The first state change confirms them, so the list is empty when a run fails later. They are not sent again, so put the text back into the composer if you want a retry. An `error` chunk in the stream arrives here too, after the stream has ended.
- `onCancel({ commands, updateState, error? })` receives everything that was pending. After an error it is called with the commands that were still waiting.
- `updateState` changes the browser's copy only.
- Stop aborts the request. In Python, `controller.is_cancelled` becomes true and the task is cancelled shortly after. In TypeScript, listen to `req.signal`.

## What it does not do

- No regenerate button: the runtime reports no reload capability. Offer it as a custom command.
- Only text and image parts of a user message are sent. A `file` part, such as a PDF, is dropped without an error. Upload such files yourself and send a link in the text or in a custom command.
- No speech, dictation or suggestion adapters. `adapters` takes `attachments` only.
- `runConfig` is ignored.
- Only `@assistant-ui/react` exports these hooks. In React Native and Ink, prefer the [data stream](./data-stream.md).
