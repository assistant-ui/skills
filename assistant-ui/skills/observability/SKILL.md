---
name: observability
description: "Traces the model and tool calls of an assistant-ui backend in Langfuse, LangSmith or Helicone, and renders trace trees and timelines inside an app with `@assistant-ui/react-o11y` (`SpanResource`, `SpanPrimitive`). Use when adding tracing to an AI SDK 7 chat route, when no traces arrive or serverless functions lose them, when spans show up twice, when runs need a user or thread id, or when an app needs its own trace view. For runs, costs, scores and traces in the Assistant Cloud dashboard use cloud; for the chat route itself use setup."
license: MIT
---

# Observability

Tracing happens on the server, around the model call, so it works the same whichever assistant-ui runtime the browser uses. `@assistant-ui/react-o11y` is a separate thing: it draws spans you already have.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick a destination

| Destination | How it connects | Choose it when |
| --- | --- | --- |
| [Assistant Cloud](../cloud/references/telemetry.md) | OpenTelemetry, plus reports from the browser | The app already stores its threads in Cloud |
| [Langfuse](./references/langfuse.md) | OpenTelemetry | You want full traces in an open source product, with prompts and evaluations |
| [LangSmith](./references/langsmith.md) | Its own AI SDK integration | The team already works with LangChain or LangGraph |
| [Helicone](./references/helicone.md) | A proxy in front of the provider | You want request logs and cost with a changed base URL and no tracing code |

Cloud and Langfuse read the same OpenTelemetry spans, so one setup can feed both. If the backend is LangGraph, trace it there; these pages cover routes that call the AI SDK.

## How AI SDK 7 emits traces

AI SDK 7 emits nothing by default. A telemetry integration turns it on, either for every call or for one:

| Where | Code | Effect |
| --- | --- | --- |
| At startup | `registerTelemetry(integration)` | Every AI SDK call is traced. No option is needed on the calls. |
| On one call | `telemetry: { integrations: integration }` | Replaces the registered integrations for that call |
| On one call | `telemetry: { isEnabled: false }` | Not traced |
| On one call | `telemetry: { recordInputs: false, recordOutputs: false }` | Traced without prompts and answers |

- **An `isEnabled: true` flag alone records nothing.** Without an integration there is no one to receive the events.
- **Register one OpenTelemetry integration.** `LangfuseVercelAiSdkIntegration` already contains `OpenTelemetry` from `@ai-sdk/otel`. Registering both writes every span twice.
- **Upgrade `ai` and `@ai-sdk/otel` together.** The newest `@ai-sdk/otel` needs a current `ai` 7.

## Rules

1. Keep keys and tracing code on the server. No tracing key belongs in a `NEXT_PUBLIC_` variable.
2. Take the user id from the session. Take the thread id from the request: `AssistantChatTransport` sends it as `id`, and with Assistant Cloud or another remote thread list it is the saved thread's id.
3. On serverless platforms, flush before the function stops. Spans leave in batches, and a function that stops after its response takes the unsent ones with it.
4. In Next.js, do not import the span processor from `instrumentation.ts` into a route in order to flush it. The route gets its own copy of the module, so the flush does nothing. Share a function on `globalThis`, as [Langfuse](./references/langfuse.md#flush-on-serverless) shows.
5. Traces contain prompts, answers and tool data. Decide what may leave your server before turning them on in production.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| No traces, no error | No integration is registered, or `instrumentation.ts` is not in the project root (or `src/`) | Register it in `register()` and restart the server |
| Traces locally, none in production | The function stopped before the batch was sent | Flush in `after()` |
| Every span appears twice | Two OpenTelemetry integrations are registered | Keep one |
| `npm install` stops with `ERESOLVE` on `@opentelemetry/*` | The newest OpenTelemetry packages need a newer `@opentelemetry/api` than `@ai-sdk/otel` ships | Use the version ranges in the reference |
| A call is missing from the global destination | Its own `telemetry.integrations` replaced the registered ones | List every integration on that call |

## References

- [langfuse](./references/langfuse.md): Next.js and Node setup, user and session ids, flushing, sending to Cloud as well.
- [langsmith](./references/langsmith.md): `LangSmithTelemetry`, thread grouping, redaction, flushing.
- [helicone](./references/helicone.md): the OpenAI proxy, the AI gateway, per-request headers.
- [react-o11y](./references/react-o11y.md): a trace tree or timeline in your own UI, with spans from Assistant Cloud as an example.

## Related skills

- [cloud](../cloud/SKILL.md): run reports, scores and feedback in Assistant Cloud.
- [setup](../setup/SKILL.md): the chat route and the runtime.
- [elements](../elements/SKILL.md): `TraceWaterfall`, a styled component for the timing of one message.
