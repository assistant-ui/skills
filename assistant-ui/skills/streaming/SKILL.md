---
name: streaming
description: "Connects a custom streaming backend to assistant-ui and makes answers survive a reload. Use when writing an endpoint with assistant-stream (createAssistantStreamResponse, AssistantTransportEncoder), wiring useDataStreamRuntime or useAssistantTransportRuntime, reading or producing the wire formats, adding resumable streams (createResumableStreamContext, the resumable option of AssistantChatTransport), or streaming from Python with create_run, DataStreamResponse or DurableAGUI. For a first AI SDK route or an AG-UI frontend use setup; for a hand-written ChatModelAdapter use runtime."
license: MIT
---

# Streaming

`assistant-stream` turns the output of an agent into bytes and back into message parts. You need it when your backend is not an AI SDK route, or when an answer has to outlive the request that started it.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Choose the protocol

| The backend | Use | Go to |
| --- | --- | --- |
| Calls `streamText` from the AI SDK, or converts its run to a UI message stream (the TypeScript OpenAI Agents SDK does, with `createAiSdkUiMessageStreamResponse`) | `useChatRuntime`. Nothing in this skill is needed, except resumable streams. | [setup, AI SDK](../setup/references/ai-sdk.md) |
| Already speaks AG-UI, as Pydantic AI does | `useAgUiRuntime` | [setup, AG-UI](../setup/references/ag-ui.md), and [python](./references/python.md) for runs that outlive the browser |
| Is yours to write, and answers one message at a time with text, reasoning and tool calls | Data stream: `createAssistantStreamResponse` with `useDataStreamRuntime` | below, and [data-stream](./references/data-stream.md) |
| Is yours to write, and the agent owns a state object (messages plus a plan, files, progress) that the UI should mirror | Assistant Transport: state operations with `useAssistantTransportRuntime` | [assistant-transport](./references/assistant-transport.md) |
| Has a fixed format you cannot change | A `ChatModelAdapter` that parses it | [setup, custom backend](../setup/references/custom-backend.md) |

The deciding question between the two custom protocols is who owns the conversation. With the data stream, the browser holds the thread and posts every message on each request. With Assistant Transport, the server state is the truth, and the browser posts commands such as `add-message`. Take the data stream unless the UI has to show agent state that is not a message.

## Data stream in two files

```bash
npm install assistant-stream @assistant-ui/react-data-stream
```

`runAgent` stands for your own model or agent loop.

```ts title="app/api/chat/route.ts"
import { createAssistantStreamResponse } from "assistant-stream";
import { runAgent } from "@/lib/agent";

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();

  return createAssistantStreamResponse(async (controller) => {
    try {
      for await (const event of runAgent({
        messages,
        system,
        tools,
        signal: req.signal,
      })) {
        if (event.type === "text") controller.appendText(event.text);
        if (event.type === "tool") {
          const call = controller.addToolCallPart({
            toolCallId: event.id,
            toolName: event.name,
            args: event.args,
          });
          call.setResponse({ result: event.result });
        }
      }
    } catch (error) {
      console.error(error);
      controller.enqueue({
        type: "error",
        path: [],
        error: "The agent failed. Try again.",
      });
    }
  });
}
```

```tsx title="app/page.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export default function Page() {
  const runtime = useDataStreamRuntime({ api: "/api/chat" });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

`createAssistantStreamResponse` returns a standard `Response`, so it works in any Fetch style server. In Express or Fastify, copy the status and headers, then pipe `Readable.fromWeb(response.body)` into the response object.

## The controller

`createAssistantStreamResponse`, `createAssistantStream` and `createAssistantStreamController` all hand you the same `AssistantStreamController`.

| Method | What it does |
| --- | --- |
| `appendText(delta)` | Extends the open text part, or opens one. |
| `appendReasoning(delta, { unstable_summary }?)` | The same for reasoning. Passing options always opens a new part. |
| `addTextPart()`, `addReasoningPart()` | Opens a part and returns `{ append, close }`. Close it yourself. |
| `addToolCallPart(name)` or `addToolCallPart({ toolCallId, toolName, args, argsText, response, providerExecuted })` | Opens a tool call and returns `{ argsText, setResponse, setApproval, close }`. |
| `appendSource(part)`, `appendFile(part)`, `appendData(part)` | Adds a complete part. The object must carry its own `type`: `"source"`, `"file"` or `"data"`. |
| `withParentId(id)` | Returns a controller whose parts carry `parentId`. |
| `merge(stream)` | Splices another `AssistantStream` in at the current position. |
| `enqueue(chunk)` | Sends a raw chunk, for what has no helper: `error`, `step-start`, `message-finish`, `update-state`. Message-level chunks take `path: []`. |

`setResponse` takes `{ result, isError?, artifact?, modelContent?, isPreliminary? }`. A final response closes the call and later ones are ignored. A preliminary response keeps it open.

## Rules

- Close every part you open explicitly. The response ends only when all parts are closed. `setResponse` closes a tool call. `argsText.close()` alone does not. If you catch an error while a part is open, close it.
- For a tool that the browser runs, stream the call without a response, call `close()` on it, and finish the message with `finishReason: "tool-calls"`. The runtime runs the tool and posts again only for that finish reason. See [data-stream](./references/data-stream.md#tools-the-browser-runs).
- Catch errors yourself. An error thrown in the callback reaches the browser as `String(error)`, message included.
- Pass `req.signal` to the model call so that Stop also stops the spending. With resumable streams do the opposite, because there a closed connection must not end the run.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| The answer is complete but the thread keeps running | A part was opened and never closed, usually a tool call without a result | Call `close()` on it |
| `Stream ended abruptly without receiving [DONE] marker` | The browser cannot read `x-vercel-ai-data-stream`, so the runtime expected a UI message stream. A warning says so, but only in development and once per page load | On a cross-origin API, list the header in `Access-Control-Expose-Headers`, or pass `protocol: "data-stream"`. If the header arrives, look at the raw response, see [encoders](./references/encoders.md#debug-a-stream) |
| A cut-off answer looks complete | The data stream has no end marker, so a connection that closes early is not an error | Send `message-finish` at the end, and treat a message without a finish reason as incomplete |
| The browser runs a tool and then nothing happens | The message finished with another reason than `tool-calls` | Enqueue a `message-finish` chunk with `tool-calls` |
| A source, file or data part never shows up | The part object has no `type` | Add the `type` field |
| Text arrives in one block at the end | Something between the server and the browser buffers or compresses the body | Turn buffering off for this route |

## References

- [data-stream](./references/data-stream.md): `useDataStreamRuntime` in full: request body, tools, approvals, options, and every frame of the format.
- [assistant-transport](./references/assistant-transport.md): build a state streaming agent endpoint, convert its state, handle commands, editing and resume.
- [encoders](./references/encoders.md): decode or re-encode a stream yourself, the chunk types, a custom encoder, debugging.
- [resumable](./references/resumable.md): keep an answer running through a reload, with stores, Stop, ownership and deployment.
- [python](./references/python.md): the Python package: `create_run`, FastAPI, LangGraph, resumable streams, and durable AG-UI threads for Pydantic AI.

## Related skills

- [setup](../setup/SKILL.md): AI SDK, AG-UI, LangGraph and other ready-made runtimes.
- [runtime](../runtime/SKILL.md): `ChatModelAdapter`, external stores, history and other adapters.
- [tools](../tools/SKILL.md): define tools and their UI, and ask for approval.
- [cloud](../cloud/SKILL.md): store threads and messages.
