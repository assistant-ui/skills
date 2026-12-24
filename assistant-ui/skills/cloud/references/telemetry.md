# Telemetry

What the dashboard knows about runs, answers and users, and how to complete, redact or extend it. For traces in another product, see [observability](../../observability/SKILL.md).

- [What is reported](#what-is-reported)
- [Model, usage and cost](#model-usage-and-cost)
- [Redact, drop or turn off](#redact-drop-or-turn-off)
- [Server traces](#server-traces)
- [Report a run yourself](#report-a-run-yourself)
- [Feedback](#feedback)
- [Scores](#scores)
- [Evaluators and Intelligence](#evaluators-and-intelligence)
- [Engagement events](#engagement-events)
- [Troubleshooting](#troubleshooting)

## What is reported

| Signal | Source | Where it shows |
| --- | --- | --- |
| Run report | The browser, once per settled reply | Runs, Models, Users, Overview |
| Server spans | Your server, over OpenTelemetry | The trace of the same run |
| Feedback | Thumbs in the message action bar | Threads, Engagement |
| Scores | Your code, evaluators, reviewers | Runs, Threads |
| Engagement events | The browser, on user actions | Engagement, and a thread's Activity tab |

Telemetry is on by default. **Run reports contain the assistant's text, tool arguments, tool results and error messages**, and tool arguments often quote the user.

## Model, usage and cost

The report reads these keys from the message metadata that the chat route streams:

| Metadata key | Becomes |
| --- | --- |
| `modelId`, `provider` | The model. Without `modelId` the run has no model and no price. |
| `usage` | Input, output, reasoning and cached tokens |
| `finishReason` | `length` and `content-filter` mark the run incomplete |
| `traceId` | The link to server spans |
| `samplingCalls` | Model calls made inside a tool, keyed by tool call id |

[The route in SKILL.md](../SKILL.md#set-up-the-ai-sdk-runtime) sends the first three. A `ChatModelAdapter` for `useLocalRuntime` puts `modelId`, `provider` and `traceId` in `metadata.custom` instead, and usage in `metadata.steps[].usage`:

```ts title="lib/chat-adapter.ts"
import type { ChatModelAdapter } from "@assistant-ui/react";
import { callBackend } from "@/lib/backend";

export const chatAdapter: ChatModelAdapter = {
  async run({ messages, abortSignal }) {
    const reply = await callBackend(messages, abortSignal);
    return {
      content: [{ type: "text", text: reply.text }],
      metadata: {
        custom: { modelId: reply.model, provider: "openai" },
        steps: [
          {
            usage: {
              inputTokens: reply.inputTokens,
              outputTokens: reply.outputTokens,
            },
          },
        ],
      },
    };
  },
};
```

Cost comes from Cloud's model catalog. If a model is listed as *Unpriced*, set its price under **Settings › Model prices**.

Label every report with the deployment, so the dashboard can compare releases:

```ts title="lib/cloud.ts"
import { AssistantCloud } from "@assistant-ui/react";

export const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
  telemetry: {
    environment: process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_RELEASE ?? "dev",
    tags: ["web"],
  },
});
```

## Redact, drop or turn off

`beforeReport` sees each report last. Return a changed copy to redact it, or `null` to skip it. A thrown error also drops the report, without a message.

```ts title="lib/cloud.ts"
import { AssistantCloud } from "@assistant-ui/react";
import type { AssistantCloudRunReport } from "assistant-cloud";

const withoutContent = (
  report: AssistantCloudRunReport,
): AssistantCloudRunReport => {
  const { output_text, tool_calls, steps, error, metadata, ...rest } = report;
  return { ...rest, total_steps: steps?.length ?? 0 };
};

export const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
  telemetry: { beforeReport: withoutContent },
});
```

This redacts the report only. The messages themselves are still stored in the thread.

| Client option | Run reports | Events | Transcript copy of LangGraph and similar |
| --- | --- | --- | --- |
| `telemetry` omitted | yes | yes | yes |
| `telemetry: { events: false }` | yes | no | yes |
| `telemetry: { messages: false }` | yes | yes | no |
| `telemetry: false` | no | no | no |

## Server traces

The browser reports what it can see. OpenTelemetry spans from the server add every model step, tool call and prompt. When both carry the same trace id, Cloud merges them into one run. For LangGraph, LangChain and ADK the spans are the only source of runs.

```bash
npm install assistant-cloud ai@latest @ai-sdk/otel @vercel/otel @opentelemetry/api@~1.9.0 @opentelemetry/sdk-trace-base@^2.1.0 @opentelemetry/exporter-trace-otlp-http@^0.223.0
```

Keep the version ranges. The newest `exporter-trace-otlp-http` needs an `@opentelemetry/api` that the other packages refuse, and `npm install` stops with `ERESOLVE`. The newest `@ai-sdk/otel` also needs a current `ai` 7.

Register the exporter and the AI SDK's OpenTelemetry integration once at startup. AI SDK 7 emits no spans until an integration is registered.

```ts title="instrumentation.ts"
import { OpenTelemetry } from "@ai-sdk/otel";
import { registerOTel } from "@vercel/otel";
import { registerTelemetry } from "ai";
import {
  createAssistantCloudSpanProcessor,
  createAssistantCloudTraceExporter,
} from "assistant-cloud/telemetry";

export function register() {
  registerOTel({
    serviceName: "my-app",
    spanProcessors: [
      "auto",
      createAssistantCloudSpanProcessor(
        createAssistantCloudTraceExporter({
          apiKey: process.env.ASSISTANT_API_KEY!,
        }),
      ),
    ],
  });
  registerTelemetry(new OpenTelemetry());
}
```

Then wrap the route's `messageMetadata`, which adds the trace id to the start of the message:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { withAssistantCloudTraceMetadata } from "assistant-cloud/telemetry";

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();
  const model = openai("gpt-6-luna");
  const result = streamText({
    model,
    messages: await convertToModelMessages(messages),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      messageMetadata: withAssistantCloudTraceMetadata(({ part }) => {
        if (part.type === "finish-step")
          return { modelId: part.response.modelId, provider: model.provider };
        if (part.type === "finish")
          return { usage: part.totalUsage, finishReason: part.finishReason };
        return undefined;
      }),
    }),
  });
}
```

- **Outside Next.js, start a span around the handler.** Next.js runs a route inside a span, which is where the trace id comes from. Express, Hono and others need `tracer.startActiveSpan("chat", ...)` around the handler, or the message carries no trace id and Cloud shows two runs. End that span when the response closes (`res.on("close", () => span.end())`), not when the handler returns: `@vercel/otel` ends all open spans with the first one, and the run loses its output and token usage.
- **On serverless platforms, flush.** Keep the span processor in a variable, set `globalThis.flushTraces = () => processor.forceFlush()` in `register()`, and call `after(() => globalThis.flushTraces?.())` in the route. Importing the processor from `@/instrumentation` flushes a second, unused copy; [Langfuse](../../observability/references/langfuse.md#flush-on-serverless) shows the complete code.
- **Spans hold prompts and answers.** Pass `telemetry: { recordInputs: false, recordOutputs: false }` to `streamText` to leave them out, or `telemetry: { isEnabled: false }` to skip a call. `beforeReport` does not affect spans.
- **Other languages** send OTLP over HTTP to `https://backend.assistant-api.com/v1/traces` with `Authorization: Bearer <API key>`. Spans need the OpenTelemetry GenAI attributes, starting with `gen_ai.operation.name`. Set `gen_ai.conversation.id` to the Cloud thread id to attach the run to its conversation.
- A 200 answer can still reject spans. Read `partialSuccess` in the response body.

[Traces](https://www.assistant-ui.com/docs/cloud/traces) lists every attribute and the merge rules, and shows how to record sub-agent calls without tracing.

## Report a run yourself

A server without a browser reports its own runs. `CloudRunReporter` applies the client's telemetry options and never throws; `cloud.runs.report(...)` takes the raw request body and returns the `run_id`.

```ts title="lib/report-run.ts"
import { CloudRunReporter, type AssistantCloud } from "assistant-cloud";

export const reportRun = (cloud: AssistantCloud, threadId: string) =>
  new CloudRunReporter(cloud).report({
    threadId,
    status: "completed",
    modelId: "gpt-6-luna",
    provider: "openai",
    usage: { inputTokens: 128, outputTokens: 96 },
    durationMs: 1420,
  });
```

`status` is `completed`, `incomplete` or `error`. The full field list is in [Run reports](https://www.assistant-ui.com/docs/cloud/run-reports).

## Feedback

With `cloud` set, the thumbs in the copied `Thread` element save on their own. In a custom message, add `ActionBarPrimitive.FeedbackPositive` and `ActionBarPrimitive.FeedbackNegative`. To collect a reason, submit it yourself inside a message:

```tsx title="components/feedback-reason.tsx"
import { useState } from "react";
import { useAui } from "@assistant-ui/react";

export function FeedbackReason() {
  const aui = useAui();
  const [comment, setComment] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        aui.message.submitFeedback({ type: "negative", comment });
      }}
    >
      <label>
        What could be better?
        <textarea
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={2000}
        />
      </label>
      <button type="submit">Send feedback</button>
    </form>
  );
}
```

Rating again replaces the earlier rating of that user. A click before the message is stored is skipped, and the console says `Skipping feedback for message …`.

## Scores

A score is a named value on one run, thread or message:

```ts title="lib/score-thread.ts"
import type { AssistantCloud } from "assistant-cloud";

export const scoreThread = (cloud: AssistantCloud, threadId: string) =>
  cloud.scores.create({
    name: "ticket_resolved",
    data_type: "boolean",
    value: true,
    thread_id: threadId,
  });
```

| `data_type` | Set | Leave out |
| --- | --- | --- |
| `numeric` | `value`, a number | `string_value` |
| `boolean` | `value` | `string_value` |
| `categorical` | `string_value` | `value` |

- Target exactly one thing: `run_id` alone, `thread_id` alone, or `message_id` together with its `thread_id`.
- `name` takes letters, digits, `.`, `_` and `-`, up to 64 characters.
- Writing the same name on the same target again, as the same author, replaces the value.
- A signed-in browser can score its own threads. A server with an API key can score any thread.
- In the browser, the thread id is `s.threadListItem.remoteId`. The local message id is not the Cloud id during the session that created it, so score the thread or use feedback there.

Read scores back with [`GET /v1/projects/scores`](./api-and-cli.md#read-a-project).

## Evaluators and Intelligence

Both run in Cloud with a model from **LLM providers**, need a paid plan, and are set up in the dashboard, not in code.

- **Evaluators** (**Settings › Evaluators**): a judge prompt with a numeric, boolean or categorical verdict, run on a sample of new conversations. Verdicts are scores with the source `evaluator`. A rule's name is fixed once it has verdicts, and deleting the rule deletes them.
- **Intelligence** (**Settings › Intelligence**): an hourly pass that finds topics, tasks, unanswered questions and sentiment. It can draft a skill for a recurring task. Your backend reads published ones from [`GET /v1/projects/skills`](./api-and-cli.md#read-a-project).

## Engagement events

The runtime records 16 kinds of user action, such as sends, stops, edits, copies and tool approvals. No event contains message text. Your own UI can add one of the same kinds:

```ts
import type { AssistantCloud } from "assistant-cloud";

export function trackSidebarSuggestion(
  cloud: AssistantCloud,
  threadId: string,
) {
  cloud.events.track({
    kind: "suggestion_clicked",
    thread_id: threadId,
    props: { source: "sidebar" },
  });
}
```

`kind` is a fixed list, so a custom event name does not work; use `props` or a score. Events are sent in batches in the background, and an event for a thread the user does not own is dropped silently. [Engagement events](https://www.assistant-ui.com/docs/cloud/engagement) lists the kinds.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| *No model reported*, no cost | The route sends no `modelId` | Add `messageMetadata` to `toUIMessageStream` |
| No runs for LangGraph, LangChain or ADK | Those runtimes report none | Export server traces |
| One reply shows as two runs | The report has no trace id, or another one | Wrap `messageMetadata`, and check that a span is active around the handler |
| No spans at all | No telemetry integration is registered | `registerTelemetry(new OpenTelemetry())` in `instrumentation.ts` |
| A trace has no thread | `gen_ai.conversation.id` is not a Cloud thread id | Send the `thread_…` id |
| A paused tool approval is missing from Runs | A run is reported only when it settles | Answer the approval |
| No reports at all | `beforeReport` returned `null` or threw, or `telemetry` is `false` | Report failures are never shown; test the callback on its own |
