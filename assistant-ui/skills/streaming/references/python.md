# Python

The `assistant-stream` package on PyPI writes the same formats as the npm package, and adds a server for durable AG-UI threads.

Contents: [Install](#install) | [Stream one answer](#stream-one-answer) | [RunController](#runcontroller) | [Responses](#responses) | [State](#state) | [LangGraph](#langgraph) | [Cancellation](#cancellation) | [Resumable streams](#resumable-streams) | [Durable AG-UI threads](#durable-ag-ui-threads) | [Gotchas](#gotchas)

## Install

```bash
pip install assistant-stream fastapi uvicorn
```

Python 3.10 or newer. Extras:

| Extra | Adds |
| --- | --- |
| `langgraph` | `append_langgraph_event` and `get_tool_call_subgraph_state` |
| `redis` | The Redis store for resumable streams |
| `pydantic-ai` | `assistant_stream.pydantic_ai`. Needs Python 3.11. |
| `postgres` | `PostgresThreadStore` |

For a plain Pydantic AI endpoint without durable runs you do not need this package. Use `AGUIAdapter` from Pydantic AI with the AG-UI runtime, see [Python agents](../../setup/references/agent-sdks.md).

## Stream one answer

`create_run` runs your callback in the background and yields its output. A response class encodes it. This endpoint works with `useDataStreamRuntime` from [data-stream](./data-stream.md). `run_agent` is your own code.

```python title="main.py"
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from assistant_stream import RunController, create_run
from assistant_stream.serialization import DataStreamResponse

from agent import run_agent

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST"],
    allow_headers=["*"],
    expose_headers=["x-vercel-ai-data-stream"],
)


class ChatRequest(BaseModel):
    messages: list[dict[str, Any]]
    tools: dict[str, Any] = {}
    system: str | None = None


@app.post("/api/chat")
async def chat(request: ChatRequest) -> DataStreamResponse:
    async def run(controller: RunController) -> None:
        async for event in run_agent(request):
            if event.type == "text":
                controller.append_text(event.text)
            elif event.type == "tool":
                call = await controller.add_tool_call(event.name, event.id)
                call.append_args_text(event.args_json)
                call.set_response(event.result)
        controller.add_message_finish("stop", input_tokens=12, output_tokens=34)

    return DataStreamResponse(create_run(run))
```

`expose_headers` lets a browser on another origin detect the format. Without it, set `protocol: "data-stream"` in `useDataStreamRuntime`.

The state streaming counterpart, with commands, is in [assistant-transport](./assistant-transport.md#backend).

## RunController

| Method | Adds |
| --- | --- |
| `append_text(delta)`, `append_reasoning(delta)` | Text to the current part, opening one if needed |
| `add_text_part()`, `add_reasoning_part(unstable_summary=None)`, `finish_part()` | Explicit part boundaries |
| `await add_tool_call(name, id=None, provider_executed=False)` | A tool call, and returns its controller |
| `add_tool_result(id, result, ...)`, `set_tool_call_approval(id, approval)` | A result or an approval for a call opened in the same response |
| `add_source(id, url, title=None)`, `add_document_source(id, title, media_type, filename=None)` | A citation |
| `add_file(data, mime_type)` | A file |
| `add_data_part(name, data)` | A named data part in the message |
| `add_data(data)`, `add_annotations(list)` | Data for the message as a whole |
| `add_step_start(message_id)`, `add_step_finish(reason, input_tokens, output_tokens, is_continued)`, `add_step_reset()` | Model call boundaries |
| `add_message_finish(reason, input_tokens=0, output_tokens=0)` | The finish. It is sent last, wherever you call it. |
| `add_error(message, code=None, severity=None)` | An error |
| `with_parent_id(id)` | Returns a controller whose parts carry that parent |
| `add_stream(stream)` | Another run's chunks |

The controller of a tool call has `append_args_text(delta)`, `set_response(result, is_error=False, artifact=None, model_content=None, is_preliminary=False)`, `set_approval({"id": ..., "prompt": ...})` and `close()`. Tool calls that are still open are closed when the callback returns.

For a tool that runs in the browser, add the call without a response and finish with `add_message_finish("tool-calls")`. The runtime sends the next request only for that reason.

Each tool call streams through its own queue, so text that you append right after a call can arrive before the call's arguments. The parts still end up in the order in which they were opened.

## Responses

| Response | Format | Heartbeat |
| --- | --- | --- |
| `DataStreamResponse(run)` | Data stream, with its header | Off. `heartbeat=15` sends a blank line after 15 idle seconds. |
| `AssistantTransportResponse(run)` | Assistant Transport events | Every 15 idle seconds, as a comment |
| `OpenAIStreamResponse(run)` | OpenAI chat completion chunks. Text and errors only. | Every 15 idle seconds |

All come from `assistant_stream.serialization` and are Starlette responses. Turn the heartbeat on for a data stream behind a proxy with an idle timeout, since a long tool call sends nothing.

## State

`controller.state` is a proxy around the JSON state. Assignments become `set` operations, and `+=` on a non-empty string becomes `append-text`. Writes in one turn of the event loop are sent together.

```python
from assistant_stream import RunController


async def run(controller: RunController) -> None:
    if controller.state is None:
        controller.state = {"messages": []}
    controller.state["status"] = "searching"
    controller.state["messages"].append({"role": "assistant", "text": "Found "})
    controller.state["messages"][-1]["text"] += "three results."
    controller.append_state_text(["messages", 0, "text"], " Done.")
```

- The state starts as `None` unless you pass `create_run(run, state=...)`. Assign an object before you write a key.
- The operations can only set and append. `pop`, `insert`, `remove` and slices raise an error. Copy with `list(controller.state["messages"])`, change the copy, and assign it.
- Everything in the state has to be JSON.

## LangGraph

`append_langgraph_event` folds LangGraph's own stream into the state. It merges message chunks by id, so the browser receives text as it is generated.

```python title="main.py"
from typing import Any

from langchain_core.messages import HumanMessage

from assistant_stream import RunController, append_langgraph_event, create_run
from assistant_stream.serialization import AssistantTransportResponse

from graph import graph


def respond(message_id: str, text: str, state: dict[str, Any] | None):
    history = list(state["messages"]) if state else []

    async def run(controller: RunController) -> None:
        if controller.state is None:
            controller.state = {"messages": []}
        message = HumanMessage(content=text, id=message_id)
        controller.state["messages"].append(message.model_dump())

        async for namespace, event_type, chunk in graph.astream(
            {"messages": [*history, message]},
            stream_mode=["messages", "updates"],
            subgraphs=True,
        ):
            append_langgraph_event(controller.state, namespace, event_type, chunk)

    return AssistantTransportResponse(create_run(run, state=state))
```

The state then holds LangChain messages. Convert them in the browser with `convertLangChainMessages` from `@assistant-ui/react-langgraph`. Other channels of the graph appear under their own keys. This graph has no checkpointer, so every run gets the whole history. With a checkpointer, pass only the new message and name the thread: `graph.astream({"messages": [message]}, config={"configurable": {"thread_id": thread_id}}, ...)`. LangGraph raises an error when the `thread_id` is missing.

If the graph runs on a LangGraph server, use the LangGraph runtime instead, see [setup](../../setup/references/langgraph.md).

## Cancellation

When the client closes the response, `controller.is_cancelled` becomes true and `controller.cancelled_event` is set. The callback has 50 ms to return before its task is cancelled. Put cleanup in `finally`.

## Resumable streams

`assistant_stream.resumable` is the Python side of [resumable streams](./resumable.md), with the same model: the run writes to a store, and every reader replays from the first byte. This server matches the `resumeApi` recipe in [assistant-transport](./assistant-transport.md#resume-after-a-reload):

```python title="main.py"
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Response
from pydantic import BaseModel

from assistant_stream import RunController
from assistant_stream.resumable import (
    create_in_memory_resumable_stream_store,
    create_resumable_assistant_stream_response,
    create_resumable_stream_context,
    create_resume_assistant_stream_response,
)
from assistant_stream.serialization import AssistantTransportEncoder

from agent import apply_command, run_agent

app = FastAPI()
streams = create_resumable_stream_context(
    store=create_in_memory_resumable_stream_store(),
    ttl_ms=60 * 60 * 1000,
)
latest: dict[str, str] = {}


class SessionRequest(BaseModel):
    sessionId: str
    commands: list[dict[str, Any]] = []
    state: dict[str, Any] | None = None


@app.post("/assistant")
async def start(request: SessionRequest) -> Response:
    stream_id = uuid4().hex
    latest[request.sessionId] = stream_id

    async def run(controller: RunController) -> None:
        controller.state = request.state or {"messages": []}
        for command in request.commands:
            apply_command(controller.state, command)
        await run_agent(controller)

    return await create_resumable_assistant_stream_response(
        context=streams,
        stream_id=stream_id,
        callback=run,
        encoder=AssistantTransportEncoder(),
    )


@app.post("/resume")
async def resume(request: SessionRequest) -> Response:
    return await create_resume_assistant_stream_response(
        context=streams,
        stream_id=latest.get(request.sessionId, "missing"),
        encoder=AssistantTransportEncoder(),
    )


@app.get("/api/runs/{session_id}")
async def is_running(session_id: str) -> Response:
    status = await streams.status(latest.get(session_id, "missing"))
    return Response(status_code=204 if status == "streaming" else 404)
```

- `controller.state = ...` at the top is required here. This helper does not take a start state, and the root assignment makes the replay independent of what the browser holds.
- Send `sessionId` through the `body` option of the runtime. Check in all three routes that it belongs to the signed-in user.
- The browser calls this server directly, so add the CORS middleware from [Stream one answer](#stream-one-answer) with `GET` and `POST` allowed, or serve both under one origin.
- Closing the response does not cancel this run. To stop it, call `await streams.delete(stream_id)`. The readers end at once, and the callback is cancelled at its next write. To interrupt a long model or tool call sooner, keep a cancel event yourself and check it there.
- With more than one worker, use Redis for the store and for `latest`:

```python
from redis.asyncio import Redis

from assistant_stream.resumable import (
    create_redis_resumable_stream_store,
    create_resumable_stream_context,
)

redis = Redis.from_url("redis://localhost:6379")
streams = create_resumable_stream_context(
    store=create_redis_resumable_stream_store(redis),
    ttl_ms=60 * 60 * 1000,
)
```

Create the Redis client without `decode_responses=True`, because the chunks are bytes. The factory refuses such a client.

## Durable AG-UI threads

`DurableAGUI` serves a Pydantic AI agent over AG-UI. The run and the transcript live on the server: the run goes on when the browser closes, and a reopened thread shows the answer so far and follows it to the end.

```bash
pip install "assistant-stream[pydantic-ai]" "pydantic-ai-slim[openai]" uvicorn
```

```python title="main.py"
from pydantic_ai import Agent
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware

from assistant_stream.pydantic_ai import DurableAGUI, SqliteThreadStore

from auth import verify_session

agent = Agent(
    "openai-responses:gpt-6-luna",
    instructions="You are a helpful assistant.",
)


async def current_user(request):
    user = await verify_session(request.headers.get("authorization"))
    return user.id if user else None


durable = DurableAGUI(
    agent,
    threads=SqliteThreadStore("threads.db"),
    owner=current_user,
    keepalive_interval=15,
)

app = Starlette(
    routes=durable.routes(prefix="/api"),
    middleware=[
        Middleware(
            CORSMiddleware,
            allow_origins=["http://localhost:3000"],
            allow_methods=["GET", "POST"],
            allow_headers=["Authorization", "Content-Type"],
        )
    ],
)
```

In FastAPI, use `app.router.routes.extend(durable.routes(prefix="/api"))`.

| Route | Does |
| --- | --- |
| `POST /agent` | Starts a run from an AG-UI `RunAgentInput` and streams it. 409 if the run id was already used. |
| `GET /threads` | `[{ id, title, running, updatedAt }]`, newest first |
| `GET /threads/{id}` | `{ id, messages, running, runId }`. While a run is active, `messages` holds only its input. |
| `GET /threads/{id}/stream` | Replays the latest run and follows it |
| `POST /threads/{id}/cancel?run=` | Stops the run and keeps the partial answer |

Options that matter:

| Option | Use |
| --- | --- |
| `owner` | Returns the user id of a request, or `None` for 401. Without it every client can read every thread. |
| `run_options` | A function of the request and the run input. Returns extra arguments for the run, such as `{"deps": ...}`. |
| `run_context` | An async context manager per run, for example for an MCP session |
| `adapter_factory` | Returns your own `AGUIAdapter` subclass. Not together with `adapter_options`. |
| `keepalive_interval` | Seconds of silence before a comment is sent. Off by default. |
| `threads`, `streams` | Where transcripts and live runs are stored |

### Frontend

The browser needs an agent that rejoins and cancels through these routes. Copy [`lib/durable-agent.ts`](https://github.com/assistant-ui/assistant-ui/blob/main/examples/with-pydantic-ai-durable/lib/durable-agent.ts) from the example, and install `@assistant-ui/react-ag-ui` and `@ag-ui/client`.

```tsx title="app/runtime-provider.tsx"
"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAgUiRuntime } from "@assistant-ui/react-ag-ui";
import { DurableHttpAgent, durableThreadHistory } from "@/lib/durable-agent";

export function RuntimeProvider({
  threadId,
  token,
  children,
}: {
  threadId: string;
  token: string;
  children: ReactNode;
}) {
  const [agent] = useState(
    () =>
      new DurableHttpAgent({
        baseUrl: "http://localhost:8000/api",
        threadId,
        headers: { Authorization: `Bearer ${token}` },
      }),
  );
  const history = useMemo(() => durableThreadHistory(agent), [agent]);
  const runtime = useAgUiRuntime({ agent, adapters: { history } });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

Keep one agent for the session. To switch threads, set `agent.threadId` and use the thread list adapter shown in `app/MyRuntimeProvider.tsx` of the same example. A thread id may contain letters, digits and `_ . : -`.

### Production

| Piece | One process | Several workers |
| --- | --- | --- |
| `threads` | `SqliteThreadStore(path)` | `await PostgresThreadStore.connect(url)`, which creates its table |
| `streams` | in memory, the default | a context with the Redis store, as above |

Create both in the Starlette or FastAPI lifespan, and close them there. A cancel that reaches another worker takes effect within `cancel_poll_interval`, one second by default.

A run belongs to the worker that started it. If that worker dies, the run ends without an answer. Each `POST /agent` replaces the stored transcript with the one the browser sent, so the server trusts the owner of a thread with its history.

With Assistant Cloud as the thread list, pass `cloud=AssistantCloudRuns(api_key=..., user=...)`, and the server stores the reply there. The browser side needs `unstable_serverRuns`. Follow the [durable threads guide](https://www.assistant-ui.com/docs/runtimes/ag-ui/durable-threads#with-assistant-cloud).

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| `'NoneType' object does not support item assignment` in the chat | `controller.state` is still `None` | Assign an object first, or pass `state=` |
| The browser reports a missing `[DONE]` for a data stream | It cannot see the format header on another origin | `expose_headers`, or `protocol` in the runtime |
| `NotImplementedError` from `controller.state` | A list operation that has no wire form | Assign a changed copy |
| The text of an exception is shown to the user | An uncaught error is sent as `str(error)` and raised again on the server | Catch it and call `add_error` with your own text |
| `ImportError` for `append_langgraph_event` | The extra is missing | Install `assistant-stream[langgraph]` |
