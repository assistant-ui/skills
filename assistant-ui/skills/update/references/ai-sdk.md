# Move to AI SDK 7

`@assistant-ui/ai-sdk` supports one AI SDK major at a time, currently 7 (`ai@^7.0.101`, `@ai-sdk/react@^4`). Migrate the AI SDK before you update the web package.

## Contents

- [Which adapter fits which major](#which-adapter-fits-which-major)
- [Stay on an older major](#stay-on-an-older-major)
- [Migrate to 7](#migrate-to-7)
- [What changes in an assistant-ui route](#what-changes-in-an-assistant-ui-route)
- [What changes on the client](#what-changes-on-the-client)
- [Stored messages](#stored-messages)

## Which adapter fits which major

| `ai` | `@ai-sdk/react` | Adapter | Web package |
| --- | --- | --- | --- |
| 7 | 4 | `@assistant-ui/ai-sdk` | 0.15 or 0.16 |
| 6 | 3 | `@assistant-ui/react-ai-sdk@1.3.40` | 0.14.26, with `@assistant-ui/tap@0.9.12` |
| 5 | 2 | `@assistant-ui/react-ai-sdk@1.1.21` | a version from the same period; keep the lockfile |
| 4 | none | `@assistant-ui/react-data-stream` | current |

`@assistant-ui/react-ai-sdk` 1.4.6 and later only re-exports `@assistant-ui/ai-sdk`. Replace the import when you touch the file:

```tsx
// Before
import { useChatRuntime } from "@assistant-ui/react-ai-sdk";
```

```tsx
import { useChatRuntime } from "@assistant-ui/ai-sdk";
```

## Stay on an older major

If the project cannot move yet, keep its lockfile and pin the assistant-ui packages exactly, without `^`. `@assistant-ui/tap` is an indirect dependency, but with 0.9.13 or later web 0.14 stops showing new messages, so pin it too. For AI SDK 6:

```bash
npm install --save-exact @assistant-ui/react@0.14.26 @assistant-ui/react-ai-sdk@1.3.40 @assistant-ui/tap@0.9.12
npm install ai@^6 @ai-sdk/react@^3
```

For React Native use `@assistant-ui/react-native@0.1.29`, and for Ink `@assistant-ui/react-ink@0.0.31`. Do not run `assistant-ui update` in that project, because it installs `@latest` for everything.

AI SDK 4 emits the data stream protocol, which `useDataStreamRuntime` from `@assistant-ui/react-data-stream` still reads. If a proxy strips the `x-vercel-ai-data-stream` header, pass `protocol: "data-stream"`.

The older lines receive no features. Treat a pin as a pause, not as a destination.

## Migrate to 7

1. Commit, then move one major at a time: 4 to 5, 5 to 6, 6 to 7. Each step has a codemod set.

   ```bash
   npm install ai@^7 @ai-sdk/react@^4 @ai-sdk/openai@latest
   npx @ai-sdk/codemod v7
   ```

   Update every `@ai-sdk/*` package in the project, not only the ones above.
2. Read the guide that ships with the installed package: `node_modules/ai/docs/08-migration-guides/`. It matches the installed version, unlike a web search result.
3. Swap the adapter: `npm uninstall @assistant-ui/react-ai-sdk && npm install @assistant-ui/ai-sdk`, and `@assistant-ui/react-data-stream` with `useDataStreamRuntime` if the project came from 4.
4. Run `npx assistant-ui@latest update`.
5. Rewrite the route and client as below.

AI SDK 7 is ESM only and raises the minimum Node.js version; check the "All Packages" section of its guide against the deployment target.

## What changes in an assistant-ui route

```ts
// Before
export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const result = streamText({
    model: openai("gpt-6-luna"),
    system,
    messages: convertToModelMessages(messages),
    tools: { ...frontendTools(tools), get_weather },
    maxSteps: 5,
  });
  return result.toUIMessageStreamResponse();
}
```

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
} from "ai";
import { z } from "zod";

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();

  const aiSDKTools = {
    ...frontendTools(tools ?? {}),
    get_weather: tool({
      description: "Get the weather for a city.",
      inputSchema: z.object({ city: z.string() }),
      execute: async ({ city }) => ({ city, temperature: 21 }),
    }),
  };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(5),
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

| Older code | AI SDK 7 | Since |
| --- | --- | --- |
| `parameters` on `tool()` | `inputSchema` | 5 |
| `maxSteps: n` | `stopWhen: isStepCount(n)` | 5, helper named `stepCountIs` until 7 |
| `result.toDataStreamResponse()` | the response helpers below | 5 |
| `convertToModelMessages(messages)` | `await convertToModelMessages(messages, { tools })` | 6 |
| `system` option | `instructions` | 7 |
| `needsApproval` on the tool | `toolApproval` on `streamText`, returning `"user-approval"` or `undefined` | 7 |
| `result.toUIMessageStreamResponse(options)` | `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) })`. Options about the content (`messageMetadata`, `sendReasoning`, `onError`, `originalMessages`) go to `toUIMessageStream`, options about the response (`headers`, `status`, `consumeSseStream`) to `createUIMessageStreamResponse` | 7 |
| `result.fullStream` | `result.stream` | 7 |
| `onFinish`, `onStepFinish` | `onEnd`, `onStepEnd` | 7 |
| `experimental_telemetry` | `telemetry`, with OpenTelemetry in `@ai-sdk/otel` | 7 |

Three of these fail quietly or late:

- **`convertToModelMessages` without `await`** passes a promise to `streamText`.
- **`convertToModelMessages` without `tools`** works, but every `toModelOutput` is skipped on results that come back from the client, so the model sees raw values.
- **System messages inside `messages`** are rejected by default in 7. Move them to `instructions`, and filter them out of old stored threads.

The request body still calls the field `system`, because that is what `AssistantChatTransport` sends. Only the `streamText` option changed its name. The deprecated forms from the last rows still run on 7, so they can wait for a second pass.

## What changes on the client

`useChatRuntime` takes a transport instead of `api`:

```tsx
// Before
const runtime = useChatRuntime({ api: "/api/chat", headers });
```

```tsx
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";

const runtime = useChatRuntime({
  transport: new AssistantChatTransport({
    api: "/api/chat",
    headers: { "x-app": "web" },
  }),
});
```

With no options, `useChatRuntime()` posts to `/api/chat`. Use `AssistantChatTransport` rather than the AI SDK's `DefaultChatTransport`, which does not forward frontend tools and system instructions.

If the route used `needsApproval`, answers still arrive the same way: keep `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses` on the client, and set `TOOL_APPROVAL_SECRET` for the route above. Every route with server tools needs it, because without it the server runs any approved call in the posted history, also one the model never made.

## Stored messages

- AI SDK 5 and later store `UIMessage` objects with `parts`. AI SDK 4 messages have `content` and `toolInvocations`, so convert stored rows once, following the 5.0 data guide in `node_modules/ai/docs/08-migration-guides/`.
- Threads in Assistant Cloud keep the `ai-sdk/v6` format name on AI SDK 7. The name identifies the stored shape, not the installed version. Do not rename it.

Current setup in full: [setup, AI SDK](../../setup/references/ai-sdk.md).
