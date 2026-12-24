# Langfuse

Langfuse receives the OpenTelemetry spans of the AI SDK: one trace per request, with a span for each model step and tool call.

## Install

```bash
npm install ai@latest @langfuse/otel @langfuse/tracing @langfuse/vercel-ai-sdk @vercel/otel
```

Langfuse needs Node.js 22 or newer.

```bash title=".env.local"
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_BASE_URL=https://cloud.langfuse.com
```

Use `https://us.cloud.langfuse.com` for the US region, or your own instance's URL.

## Register it in Next.js

`instrumentation.ts` goes in the project root, or in `src/` if the app has one.

```ts title="instrumentation.ts"
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { LangfuseVercelAiSdkIntegration } from "@langfuse/vercel-ai-sdk";
import { registerOTel } from "@vercel/otel";
import { registerTelemetry } from "ai";

declare global {
  var flushTraces: (() => Promise<unknown>) | undefined;
}

export function register() {
  const langfuse = new LangfuseSpanProcessor();
  registerOTel({ serviceName: "my-app", spanProcessors: ["auto", langfuse] });
  registerTelemetry(new LangfuseVercelAiSdkIntegration());
  globalThis.flushTraces = () => langfuse.forceFlush();
}
```

Every AI SDK call in the app is now traced.

## Name the trace, user and thread

Wrap the call in `propagateAttributes`. Langfuse groups the traces of one `sessionId` into a session, so use the thread id for it.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { propagateAttributes } from "@langfuse/tracing";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import { getSession } from "@/lib/session";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id, messages }: { id: string; messages: UIMessage[] } =
    await req.json();
  const modelMessages = await convertToModelMessages(messages);

  const result = propagateAttributes(
    { traceName: "chat", userId: session.userId, sessionId: id },
    () =>
      streamText({
        model: openai("gpt-6-luna"),
        messages: modelMessages,
        abortSignal: req.signal,
      }),
  );

  after(() => globalThis.flushTraces?.());

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

`getSession` stands for the app's own session check. Leave `userId` or `sessionId` out when there is no real value; a placeholder puts everyone in one session.

## Flush on serverless

`after()` runs once the streamed response has finished, when all spans have ended. The flush goes through `globalThis` because Next.js bundles `instrumentation.ts` and the route separately. A processor imported from `@/instrumentation` would be a second, unregistered instance: its `forceFlush()` returns at once and sends nothing.

On a server that keeps running, the batches go out on their own and `after` is not needed.

## Register it outside Next.js

```bash
npm install ai@latest @langfuse/otel @langfuse/tracing @langfuse/vercel-ai-sdk @opentelemetry/sdk-node@^0.223.0
```

Langfuse supports `@opentelemetry/sdk-node` below 0.300. Import this file before any code that calls the AI SDK:

```ts title="tracing.ts"
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { LangfuseVercelAiSdkIntegration } from "@langfuse/vercel-ai-sdk";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { registerTelemetry } from "ai";

export const langfuse = new LangfuseSpanProcessor();

new NodeSDK({ spanProcessors: [langfuse] }).start();
registerTelemetry(new LangfuseVercelAiSdkIntegration());
```

Call `await langfuse.forceFlush()` before a short script or job exits.

## Send the spans to Assistant Cloud too

Add the Cloud processor to the same list. The spans are created once and exported twice, so do not register a second integration.

```bash
npm install assistant-cloud @opentelemetry/api@~1.9.0 @opentelemetry/sdk-trace-base@^2.1.0 @opentelemetry/exporter-trace-otlp-http@^0.223.0
```

```ts title="instrumentation.ts"
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { LangfuseVercelAiSdkIntegration } from "@langfuse/vercel-ai-sdk";
import { registerOTel } from "@vercel/otel";
import { registerTelemetry } from "ai";
import {
  createAssistantCloudSpanProcessor,
  createAssistantCloudTraceExporter,
} from "assistant-cloud/telemetry";

declare global {
  var flushTraces: (() => Promise<unknown>) | undefined;
}

export function register() {
  const processors = [
    new LangfuseSpanProcessor(),
    createAssistantCloudSpanProcessor(
      createAssistantCloudTraceExporter({
        apiKey: process.env.ASSISTANT_API_KEY!,
      }),
    ),
  ];
  registerOTel({
    serviceName: "my-app",
    spanProcessors: ["auto", ...processors],
  });
  registerTelemetry(new LangfuseVercelAiSdkIntegration());
  globalThis.flushTraces = () =>
    Promise.all(processors.map((processor) => processor.forceFlush()));
}
```

The route also needs the trace id in its message metadata, so that Cloud can match the browser's report: see [server traces](../../cloud/references/telemetry.md#server-traces). To open Langfuse from a run in the Cloud dashboard, set **Settings › Telemetry › Trace link template** to your project's trace URL with `{trace_id}` in it.

## Check it

Send a message that uses a tool. Langfuse should show one trace named `chat`, with a model span per step, a tool span, token counts, and the user and session as filters. If nothing arrives, check that the keys are set in the environment that serves the request, and that they belong to the region in `LANGFUSE_BASE_URL`.

Prompt links, tags and masking are in the [Langfuse AI SDK guide](https://langfuse.com/integrations/frameworks/vercel-ai-sdk).
