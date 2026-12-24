# Encoders, decoders and chunks

An `AssistantStream` is a `ReadableStream<AssistantStreamChunk>`. An encoder turns it into response bytes, and the matching decoder turns the bytes back into the same chunks. Open this page to read a stream yourself, to change its format, or to write one that no helper covers.

## Pick the pair

| Class | Direction | Content type | Loses |
| --- | --- | --- | --- |
| `DataStreamEncoder`, `DataStreamDecoder` | both | `text/plain; charset=utf-8`, plus `x-vercel-ai-data-stream: v1` | `providerMetadata`, and the start of a text or reasoning part |
| `AssistantTransportEncoder`, `AssistantTransportDecoder` | both | `text/event-stream` | nothing: each chunk is one JSON event |
| `UIMessageStreamDecoder` | decode only | `text/event-stream` | |
| `PlainTextEncoder`, `PlainTextDecoder` | both | `text/plain; charset=utf-8` | everything except text |

All come from `assistant-stream`. To write a UI message stream, use the AI SDK. This package only reads that format.

`createAssistantStreamResponse` always uses `DataStreamEncoder`. For another format, build the stream and encode it:

```ts
import {
  AssistantStream,
  AssistantTransportEncoder,
  createAssistantStream,
} from "assistant-stream";

export function GET() {
  const stream = createAssistantStream((controller) => {
    controller.appendText("Hello");
  });
  return AssistantStream.toResponse(stream, new AssistantTransportEncoder());
}
```

`createAssistantStreamController()` returns `[stream, controller]` instead of taking a callback. Use it when the writer is created later than the response, and call `controller.close()` yourself.

An encoder or decoder instance belongs to one stream. Create a new one each time.

## Read a stream

Inside a `ChatModelAdapter`, let the accumulator build the message. It yields a complete snapshot after every chunk, which is what `run` has to yield.

```ts title="lib/chat-adapter.ts"
import type { ChatModelAdapter } from "@assistant-ui/react";
import {
  AssistantMessageStream,
  AssistantStream,
  DataStreamDecoder,
} from "assistant-stream";

export const chatAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }) {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: abortSignal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Chat failed with status ${response.status}`);
    }

    const chunks = AssistantStream.fromResponse(
      response,
      new DataStreamDecoder(),
    );
    for await (const message of AssistantMessageStream.fromAssistantStream(
      chunks,
    )) {
      yield message;
    }
  },
};
```

This adapter does not run frontend tools. `useDataStreamRuntime` does, so prefer it when your endpoint speaks one of its two formats.

`await AssistantMessageStream.fromAssistantStream(chunks).unstable_result()` waits for the end and returns the final message, which is handy in a test or a job. The method can change in any release.

### Decoder options

| Decoder | Options |
| --- | --- |
| `DataStreamDecoder` | `strict`, `maxLineLength` |
| `AssistantTransportDecoder` | `strict`, `maxLineLength`, `maxEventLength` |
| `UIMessageStreamDecoder` | `onData`, `maxLineLength`, `maxEventLength` |

- `strict` defaults to true. In `DataStreamDecoder`, an unknown prefix, a value of the wrong shape or a repeated tool call id then errors the stream. With `strict: false` it is logged and dropped.
- `AssistantTransportDecoder` drops an invalid chunk with a warning in both modes. There, `strict` decides whether a missing `data: [DONE]` or a named event is an error (`Stream ended abruptly without receiving [DONE] marker`) or a warning. `UIMessageStreamDecoder` always requires `[DONE]`.
- The limits default to 16 MiB. A base64 file in one frame can reach them, so send a URL.
- `onData` receives the `data-*` parts that an AI SDK route writes. Parts marked `transient` go only there.

## Chunk types

Every chunk has a `path`. It is `[]` for the message as a whole, and `[2]` for something that belongs to the third part. The controller sets it for you, except in `enqueue`.

| `type` | Fields | Meaning |
| --- | --- | --- |
| `part-start` | `part` | Opens a part. `path` is `[]`. |
| `text-delta` | `textDelta` | Text, reasoning, or tool arguments, depending on the part |
| `tool-call-args-text-finish` | | The arguments are complete |
| `tool-call-approval` | `approval: { id, approved?, reason?, prompt? }` | Asks for a decision, or records one |
| `result` | `result`, `isError`, `isPreliminary?`, `artifact?`, `modelContent?`, `messages?` | Tool result |
| `part-finish` | | Closes a part |
| `step-start` | `messageId` | A model call begins |
| `step-finish` | `finishReason`, `usage`, `isContinued` | A model call ends |
| `step-reset` | | Drops the parts since the last `step-start` |
| `message-finish` | `finishReason`, `usage` | The message ends |
| `error` | `error`, `code?`, `severity?` | The message fails |
| `data` | `data` | An array of app data for the message |
| `annotations` | `annotations` | An array of annotations for the message |
| `update-state` | `operations` | Changes to a mirrored state |

`finishReason` is `stop`, `length`, `content-filter`, `tool-calls`, `error`, `other` or `unknown`. `stop` and `unknown` complete the message, `tool-calls` leaves it waiting for tools, and the others mark it incomplete.

The `part` of a `part-start` has a `type` of `text`, `reasoning`, `tool-call`, `source`, `file` or `data`, and an optional `parentId`.

### Real bytes

`AssistantTransportEncoder` for a tool call and a finish:

```text
data: {"type":"part-start","part":{"type":"tool-call","toolName":"get_weather","toolCallId":"call_1"},"path":[]}

data: {"type":"text-delta","path":[2],"textDelta":"{\"city\":"}

data: {"type":"text-delta","path":[2],"textDelta":"\"Oslo\"}"}

data: {"type":"result","path":[2],"result":{"tempC":4},"isError":false}

data: {"type":"tool-call-args-text-finish","path":[2]}

data: {"type":"part-finish","path":[2]}

data: {"type":"message-finish","path":[],"finishReason":"stop","usage":{"inputTokens":12,"outputTokens":34}}

data: [DONE]

```

The same stream in the data stream format is in [data-stream](./data-stream.md#wire-format).

## Write your own encoder

An encoder is a transform from chunks to bytes with optional `headers`. `AssistantStream.toResponse` copies the headers onto the response.

```ts title="lib/ndjson-encoder.ts"
import type { AssistantStreamChunk } from "assistant-stream";

export class NdjsonEncoder extends TransformStream<
  AssistantStreamChunk,
  Uint8Array<ArrayBuffer>
> {
  headers = new Headers({ "Content-Type": "application/x-ndjson" });

  constructor() {
    const encoder = new TextEncoder();
    super({
      transform(chunk, controller) {
        controller.enqueue(encoder.encode(`${JSON.stringify(chunk)}\n`));
      },
    });
  }
}
```

## Debug a stream

Look at the bytes before you suspect the decoder:

```bash
curl -N -i http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":[{"type":"text","text":"Hi"}]}],"tools":{}}'
```

1. Compare the headers with the table at the top. The data stream is `text/plain`, not `text/event-stream`.
2. Watch the timing. If everything arrives at once, a proxy, a compression middleware or the server framework is buffering.
3. Check the end. Server-sent events must end with `[DONE]`. If curl does not return, a part is still open.
4. Look for warnings in the console that start with `Dropped invalid`. A frame whose JSON does not parse is dropped with that warning, in strict mode too.
