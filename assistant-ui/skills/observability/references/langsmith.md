# LangSmith

LangSmith has its own integration for AI SDK 7, `LangSmithTelemetry`. It does not use OpenTelemetry, so it needs no `instrumentation.ts` and no `@ai-sdk/otel`.

A LangGraph backend traces itself. Use this page only for a route that calls the AI SDK directly.

## Install

```bash
npm install ai@latest langsmith ws
```

```bash title=".env.local"
LANGSMITH_TRACING=true
LANGSMITH_API_KEY=lsv2_pt_...
LANGSMITH_PROJECT=my-app
```

Nothing is sent unless `LANGSMITH_TRACING` is `true`. Without `LANGSMITH_PROJECT` the traces go to the default project.

## Trace the chat route

Pass the integration on the call. That way each trace carries its own user and thread, and the flush uses the same client:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { Client } from "langsmith";
import { LangSmithTelemetry } from "langsmith/experimental/vercel";
import { after } from "next/server";
import { getSession } from "@/lib/session";

const client = new Client();

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id, messages }: { id: string; messages: UIMessage[] } =
    await req.json();

  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages),
    abortSignal: req.signal,
    telemetry: {
      integrations: LangSmithTelemetry({
        client,
        name: "chat",
        metadata: { thread_id: id, user_id: session.userId },
      }),
    },
  });

  after(() => client.awaitPendingTraceBatches());

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

- `thread_id` in the metadata groups the traces of one conversation into a LangSmith thread. The integration puts the metadata on child runs too, which LangSmith requires for thread totals.
- `after()` keeps a serverless function alive until the batch is sent. Outside Next.js, use the platform's `waitUntil`, or await the call after the stream has finished.
- `getSession` stands for the app's own session check.

## Trace every call

To trace the whole app with one name and no per-request metadata, register it once, for example in the `register()` function of `instrumentation.ts`:

```ts title="instrumentation.ts"
import { registerTelemetry } from "ai";
import { LangSmithTelemetry } from "langsmith/experimental/vercel";

export function register() {
  registerTelemetry(LangSmithTelemetry());
}
```

A call with its own `telemetry.integrations` ignores the registered ones. If the app also sends OpenTelemetry spans to Assistant Cloud or Langfuse, list both on that call: `integrations: [LangSmithTelemetry({ client }), new OpenTelemetry()]`.

## Leave content out

`processInputs` and `processOutputs` rewrite what the root run stores, and `processChildLLMRunInputs` and `processChildLLMRunOutputs` do the same for each model call. Set all four when prompts must not leave the server:

```ts title="lib/langsmith.ts"
import { LangSmithTelemetry } from "langsmith/experimental/vercel";

const hidden = () => ({ hidden: true });

export const privateTelemetry = LangSmithTelemetry({
  processInputs: hidden,
  processOutputs: hidden,
  processChildLLMRunInputs: hidden,
  processChildLLMRunOutputs: hidden,
});
```

`telemetry: { recordInputs: false, recordOutputs: false }` on the call removes prompts and answers before any integration sees them.

## Gotchas

- **`wrapAISDK` is for AI SDK 5 and 6.** LangSmith documents `LangSmithTelemetry` for version 7. Do not use both on one call.
- **Flushing a different client sends nothing.** `awaitPendingTraceBatches()` waits only for the client it is called on, so pass that client to `LangSmithTelemetry`.
- **The import path contains `experimental`.** It can change with a `langsmith` release, so pin the version.

More in LangSmith's [AI SDK guide](https://docs.langchain.com/langsmith/trace-with-vercel-ai-sdk).
