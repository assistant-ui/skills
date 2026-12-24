# Data stream

`useDataStreamRuntime` from `@assistant-ui/react-data-stream` posts the thread to your endpoint and renders the parts that stream back. It is a `LocalRuntime` underneath: the browser holds the messages, and every option of `useLocalRuntime` works.

Contents: [Client](#client) | [Request body](#request-body) | [Which format is decoded](#which-format-is-decoded) | [Tools the server runs](#tools-the-server-runs) | [Tools the browser runs](#tools-the-browser-runs) | [Approvals](#approvals) | [Steps and usage](#steps-and-usage) | [Wire format](#wire-format)

## Client

```tsx title="app/runtime-provider.tsx"
"use client";

import type { ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { getAccessToken } from "@/lib/auth";
import toolkit from "./toolkit";

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useDataStreamRuntime({
    api: "/api/chat",
    headers: async () => ({
      Authorization: `Bearer ${await getAccessToken()}`,
    }),
    body: async ({ threadId }) => ({ conversationId: threadId }),
    onError: (error) => console.error(error),
  });
  const config = AuiConfig({ tools: Tools({ toolkit }) });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

| Option | Notes |
| --- | --- |
| `api` | Relative in a browser app. Absolute in React Native, Ink and any other process without an origin. |
| `headers`, `body` | A value, or an async function called for every request. The `body` function receives `{ threadId }`. |
| `protocol` | `"data-stream"` or `"ui-message-stream"`. Set it only when the response header cannot be read. |
| `credentials` | Defaults to `"same-origin"`. |
| `onResponse`, `onFinish`, `onError`, `onCancel` | A failed request is not retried. The message ends as `incomplete` with the error. |
| `onData` | Called for `data-*` parts, in the UI message stream format only. |
| `sendExtraMessageFields` | Adds the message id to each posted message as `unstable_id`. |
| `maxStreamLineLength`, `maxStreamEventLength` | Limits on one line and one event. Both default to 16 MiB. |

In React Native and Ink, use the same hook with the provider of that package.

## Request body

This is a second request, posted after the browser ran a tool. Ids are shortened.

```json
{
  "messages": [
    { "role": "user", "content": [{ "type": "text", "text": "Weather in Oslo?" }] },
    {
      "role": "assistant",
      "content": [
        {
          "type": "tool-call",
          "toolCallId": "c1",
          "toolName": "get_weather",
          "input": { "city": "Oslo" }
        }
      ]
    },
    {
      "role": "tool",
      "content": [
        {
          "type": "tool-result",
          "toolCallId": "c1",
          "toolName": "get_weather",
          "output": { "type": "json", "value": { "tempC": 4 } }
        }
      ]
    }
  ],
  "tools": {
    "get_weather": {
      "description": "Current weather",
      "parameters": { "type": "object", "properties": { "city": { "type": "string" } } }
    }
  },
  "threadId": "thread_1",
  "parentId": "m1",
  "runConfig": {}
}
```

- `messages` has the shape of AI SDK model messages. An AI SDK server can pass it to `streamText` as it is, without `convertToModelMessages`. For another provider, map these parts to its format. A file or image part is `{ type: "file", data, mediaType }`.
- `system` is a separate top-level string, present when the app registered instructions.
- `tools` is a record keyed by tool name. Tools with `type: "backend"` and disabled tools are left out.
- Fields from your `body` option are merged last and win. A `tools` key there replaces the schemas that the runtime collected.
- `threadId` is a local id until a thread list with a backend is configured, so do not use it as a database key before that.

`toGenericMessages` from `assistant-stream` converts assistant-ui messages inside a `ChatModelAdapter` in the browser. It does not read this request body.

## Which format is decoded

The hook reads two formats and picks one from the response headers:

| Header | Format | Sent by |
| --- | --- | --- |
| `x-vercel-ai-data-stream: v1` | Data stream | `createAssistantStreamResponse`, and `DataStreamResponse` in Python |
| `x-vercel-ai-ui-message-stream: v1` | UI message stream | `createUIMessageStreamResponse` from the AI SDK |
| neither | Read as a UI message stream, with a console warning in development | |

A browser hides both headers on a cross-origin response unless the server exposes them, so either expose the header or set `protocol`.

## Tools the server runs

Open the call, stream or pass its arguments, and set the result. The UI shows the registered renderer for that tool name.

```ts title="app/api/chat/route.ts"
import { createAssistantStreamResponse } from "assistant-stream";
import { getWeather } from "@/lib/weather";

export async function POST() {
  return createAssistantStreamResponse(async (controller) => {
    const call = controller.addToolCallPart({
      toolCallId: "call_1",
      toolName: "get_weather",
    });
    call.argsText.append('{"city":');
    call.argsText.append('"Oslo"}');

    try {
      call.setResponse({ result: await getWeather("Oslo") });
    } catch {
      call.setResponse({ result: "The lookup failed.", isError: true });
    }
    controller.appendText("It is 4 degrees in Oslo.");
  });
}
```

If the toolkit in the browser also has an `execute` for that name, set the result before the arguments are closed, or pass `providerExecuted: true`. Otherwise the browser runs its own version.

## Tools the browser runs

A frontend tool runs inside the browser as soon as its arguments are complete, or when the step finishes if you send step frames. Three things have to be right on the server:

```ts title="app/api/chat/route.ts"
import { createAssistantStreamResponse } from "assistant-stream";

export async function POST() {
  return createAssistantStreamResponse((controller) => {
    const call = controller.addToolCallPart({
      toolCallId: "call_1",
      toolName: "get_weather",
      args: { city: "Oslo" },
    });
    call.close();

    controller.enqueue({
      type: "message-finish",
      path: [],
      finishReason: "tool-calls",
      usage: { inputTokens: 12, outputTokens: 34 },
    });
  });
}
```

1. The call has no response.
2. `call.close()` ends the part. Without it the response stays open.
3. The message finishes with `tool-calls`. The runtime then posts again with the tool result, and the next response continues the same assistant message.

The schema has to reach your server through the `tools` field. A toolkit compiled with `"use generative"` leaves frontend schemas out of the browser build, because it expects your server to import the same file. Use the `backendless` build option when the server only reads the request, see [toolkits](../../tools/references/toolkits.md).

If your backend sends step frames, the runtime stops after `maxSteps` steps, 2 by default, and the message ends as `incomplete` with the reason `tool-calls`. Raise the option for longer tool loops. Without step frames nothing counts the steps, so limit the loop on the server.

## Approvals

A tool made with `humanTool()` works like a frontend tool that waits: stream the call, close it, finish with `tool-calls`, and the next request arrives when its UI calls `addResult`. Calling `human()` inside an `execute` function is not supported by this runtime and fails the tool call with `Tool interrupt is not supported in data stream runtime`.

To gate a tool that the server runs, attach an approval to the open call:

```ts
import type { AssistantStreamController } from "assistant-stream";

export function askToDelete(
  controller: AssistantStreamController,
  path: string,
) {
  const call = controller.addToolCallPart({
    toolCallId: "call_2",
    toolName: "delete_file",
    args: { path },
  });
  call.setApproval({ id: "approval_1", prompt: `Delete ${path}?` });
  call.close();
  controller.enqueue({
    type: "message-finish",
    path: [],
    finishReason: "tool-calls",
    usage: { inputTokens: 0, outputTokens: 0 },
  });
}
```

After the user decides, the next request carries the pair that AI SDK servers read: a `tool-approval-request` part next to the call, and a `tool-approval-response` part with `approvalId` and `approved` in the following `tool` message. Check the decision against your own record of the request before you act on it, since the browser sends it.

To return the result of the approved call, open the call again in that response with the same `toolCallId`, name and arguments, and set its result. The runtime merges it into the call the user approved. In Python use `add_tool_call(name, id)` and `set_response`. A bare result, as from `add_tool_result`, fails there because the call belongs to an earlier response.

## Steps and usage

For an agent loop with several model calls, enqueue `step-start` with a `messageId` before each call and `step-finish` with `finishReason`, `usage` and `isContinued` after it. `step-reset` discards the parts since the last `step-start`, for a retry in the middle of an answer.

`usage` holds `inputTokens` and `outputTokens`.

## Wire format

One frame per line: a prefix, a colon, JSON. The content type is `text/plain; charset=utf-8`. This is real output of `DataStreamEncoder`:

```text
f:{"path":[],"messageId":"msg_1"}
aui-reasoning-part-start:{"unstable_summary":"Weather lookup"}
g:"Checking."
0:"Looking it up."
b:{"toolName":"get_weather","toolCallId":"call_1"}
c:{"toolCallId":"call_1","argsTextDelta":"{\"city\":"}
c:{"toolCallId":"call_1","argsTextDelta":"\"Oslo\"}"}
a:{"toolCallId":"call_1","result":{"tempC":4}}
h:{"sourceType":"url","id":"s1","url":"https://example.com"}
aui-data:{"name":"forecast","data":{"days":3}}
d:{"path":[],"finishReason":"stop","usage":{"inputTokens":12,"outputTokens":34}}
```

| Prefix | Value |
| --- | --- |
| `0` | text delta, a string |
| `g` | reasoning delta, a string |
| `b` | tool call start: `{ toolCallId, toolName, providerExecuted?, parentId? }` |
| `c` | arguments delta: `{ toolCallId, argsTextDelta, isFinal? }` |
| `a` | tool result: `{ toolCallId, result, artifact?, isError?, isPreliminary?, modelContent?, messages? }` |
| `9` | complete tool call: `{ toolCallId, toolName, args }`. Decoded, never written by the encoder. |
| `h` | source: `{ sourceType: "url", id, url, title? }` or `{ sourceType: "document", id, title, mediaType, filename? }` |
| `k` | file: `{ data, mimeType, parentId? }` |
| `f`, `e`, `d` | step start, step finish, message finish |
| `2` | message data, an array. `[{"type":"aui-step-reset"}]` is reserved for a step reset. |
| `8` | annotations, an array |
| `3` | error: a string, or `{ error, code?, severity? }` |
| `aui-data` | named data part: `{ name, data, parentId? }` |
| `aui-reasoning-part-start` | starts a reasoning part that has a summary |
| `aui-text-delta`, `aui-reasoning-delta` | deltas of a part with a `parentId` |
| `aui-tool-call-approval` | `{ toolCallId, approval }` |
| `aui-state` | state operations, see [assistant-transport](./assistant-transport.md#state-operations) |

If you write this format by hand in another language, send the header, start every tool call with `b` before its `c` and `a` frames, and use each `toolCallId` once per response. The decoder is strict: an unknown prefix, a value of the wrong type, a repeated id, or a result for an unknown call fails the message. Blank lines are ignored, so they work as a keepalive.

Two things the format cannot carry: `providerMetadata` on text and reasoning, and the boundary between two text parts or two reasoning parts in a row, which arrive as one. Give reasoning parts an `unstable_summary` when they must stay apart. The Assistant Transport encoding keeps both.
