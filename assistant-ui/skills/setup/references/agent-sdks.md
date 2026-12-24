# Pydantic AI and the OpenAI Agents SDK

Neither framework has its own assistant-ui package. Each one streams a protocol that an existing runtime reads.

| Agent | Server sends | Runtime |
| --- | --- | --- |
| Pydantic AI | AG-UI events, from `AGUIAdapter` | `useAgUiRuntime` |
| OpenAI Agents SDK in Python | The data stream protocol, from the `assistant-stream` package | `useDataStreamRuntime` |
| OpenAI Agents SDK in TypeScript | An AI SDK UI message stream, from `@openai/agents-extensions` | `useChatRuntime` |

The Python servers run on another origin than the page, so each needs a CORS entry for it. Authenticate the request in the server before you deploy, and add the header you use to `allow_headers`. Model keys stay in the server's environment.

## Pydantic AI

```bash
pip install 'pydantic-ai-slim[ag-ui,openai]' fastapi uvicorn
```

```python title="server.py"
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic_ai import Agent
from pydantic_ai.ui.ag_ui import AGUIAdapter

agent = Agent(
    "openai-responses:gpt-6-luna",
    instructions="Use get_current_time when asked for the time.",
)


@agent.tool_plain
def get_current_time() -> str:
    """Return the current time in UTC."""
    return datetime.now(timezone.utc).isoformat()


app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.post("/agent")
async def run_agent(request: Request):
    return await AGUIAdapter.dispatch_request(request, agent=agent)
```

Start it with `uvicorn server:app --port 8000`. On the page:

```bash
npm install @assistant-ui/react @assistant-ui/react-ag-ui @ag-ui/client
```

```tsx title="app/assistant.tsx"
"use client";

import { HttpAgent } from "@ag-ui/client";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAgUiRuntime } from "@assistant-ui/react-ag-ui";
import { useState } from "react";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const [agent] = useState(
    () => new HttpAgent({ url: "http://localhost:8000/agent" }),
  );
  const runtime = useAgUiRuntime({ agent });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

The page sends the conversation with every run, so the server stores nothing. Tools registered in the page are sent too, and the agent can call them. History, thread lists, agent state and interrupts are options of the runtime; see [ag-ui.md](./ag-ui.md).

- **The answer should survive a closed tab.** Replace the endpoint with `DurableAGUI` from `assistant_stream.pydantic_ai` (`pip install "assistant-stream[pydantic-ai]"`, Python 3.11 or later). It keeps the run going on the server and stores the transcript; the page needs a small agent class as well. See [durable threads](https://www.assistant-ui.com/docs/runtimes/ag-ui/durable-threads).
- **The page already uses `useChatRuntime`.** Keep it, and answer with `VercelAIAdapter.dispatch_request(request, agent=agent, sdk_version=7)` from `pydantic_ai.ui.vercel_ai`. The default `sdk_version` is 5. Tools and instructions registered in the page do not reach the agent this way.

## OpenAI Agents SDK in Python

`create_run` from `assistant-stream` gives you a controller, and you forward the agent's events to it.

```bash
pip install openai-agents assistant-stream fastapi uvicorn
```

```python title="server.py"
from datetime import datetime, timezone

from agents import Agent, Runner, function_tool
from assistant_stream import RunController, create_run
from assistant_stream.serialization import DataStreamResponse
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from openai.types.responses import ResponseTextDeltaEvent
from pydantic import BaseModel


@function_tool
def get_current_time() -> str:
    """Return the current time in UTC."""
    return datetime.now(timezone.utc).isoformat()


agent = Agent(
    name="Assistant",
    instructions="Use get_current_time when asked for the time.",
    model="gpt-6-luna",
    tools=[get_current_time],
)

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["POST"],
    allow_headers=["Content-Type", "Authorization"],
)


class ChatRequest(BaseModel):
    messages: list[dict]


def to_agent_input(messages: list[dict]) -> list[dict]:
    """Keep the text turns. The page also sends tool calls, results and files."""
    turns = []
    for message in messages:
        if message["role"] not in ("user", "assistant"):
            continue
        text = "".join(p["text"] for p in message["content"] if p["type"] == "text")
        if text:
            turns.append({"role": message["role"], "content": text})
    return turns


@app.post("/chat")
async def chat(request: ChatRequest):
    async def run(controller: RunController):
        result = Runner.run_streamed(agent, to_agent_input(request.messages))
        calls = {}
        async for event in result.stream_events():
            if event.type == "raw_response_event":
                if isinstance(event.data, ResponseTextDeltaEvent):
                    controller.append_text(event.data.delta)
            elif event.type == "run_item_stream_event":
                item = event.item
                if event.name == "tool_called":
                    call = await controller.add_tool_call(item.tool_name, item.call_id)
                    call.append_args_text(getattr(item.raw_item, "arguments", "{}"))
                    calls[item.call_id] = call
                elif event.name == "tool_output" and item.call_id in calls:
                    calls[item.call_id].set_response(item.output)

    return DataStreamResponse(create_run(run))
```

```bash
npm install @assistant-ui/react @assistant-ui/react-data-stream
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useDataStreamRuntime({
    api: "http://localhost:8000/chat",
    protocol: "data-stream",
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

Keep `protocol: "data-stream"`. The server names the protocol in a response header, but a page on another origin cannot read that header unless CORS exposes it. The runtime would then try to read the reply as another format.

If the SDK keeps the conversation in a session, pass only the newest user message; sending the whole history as well stores it twice. The controller's other methods (reasoning, sources, approvals, data parts) are in [python](../../streaming/references/python.md).

## OpenAI Agents SDK in TypeScript

```bash
npm install @openai/agents @openai/agents-extensions @assistant-ui/react @assistant-ui/ai-sdk ai zod
```

```ts title="app/api/chat/route.ts"
import {
  Agent,
  assistant,
  run,
  tool,
  user,
  type AgentInputItem,
} from "@openai/agents";
import { createAiSdkUiMessageStreamResponse } from "@openai/agents-extensions/ai-sdk-ui";
import type { UIMessage } from "ai";
import { z } from "zod";

export const maxDuration = 30;

const getTime = tool({
  name: "get_current_time",
  description: "Return the current time in UTC.",
  parameters: z.object({}),
  execute: async () => new Date().toISOString(),
});

const agent = new Agent({
  name: "Assistant",
  instructions: "Use get_current_time when asked for the time.",
  model: "gpt-6-luna",
  tools: [getTime],
});

const toAgentInput = (messages: UIMessage[]): AgentInputItem[] =>
  messages.flatMap((message) => {
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n");
    if (!text) return [];
    return [message.role === "assistant" ? assistant(text) : user(text)];
  });

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();
  const result = await run(agent, toAgentInput(messages), {
    stream: true,
    signal: req.signal,
  });
  return createAiSdkUiMessageStreamResponse(result);
}
```

The page is the one from [ai-sdk.md](./ai-sdk.md#route-and-page). The helper converts only the agent's output. Tools and instructions registered in the page, and answers to approvals, reach the route in the request body, and your code has to connect them to the agent. The same rule for sessions applies: with one, send only the new turn.
