---
name: tools
description: "Defines tools the model can call in assistant-ui and renders their calls. Use when writing a \"use generative\" toolkit (defineToolkit, humanTool, stubTool, externalTool, providerTool), adding its build plugin, wiring AISDKToolkit or frontendTools into a route, building a tool UI, asking the user to approve or answer, connecting server-side MCP servers, MCP Apps or WebMCP, or showing sub-agent messages; also when a tool is never called, the chat stops after a tool, or a call renders nothing. For UI the model composes use generative-ui; for MCP servers end users add in the browser use react-mcp."
license: MIT
---

# Tools

A toolkit is a named map of tools: each key is the name the model sees, and each entry holds the schema, the executor and the renderer. You write it once in a `"use generative"` file, and a build plugin splits it into a server build and a client build.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick the tool kind

The compiler reads the kind from `execute` and writes `type` itself. Never write `type` in a `"use generative"` file.

| The tool | `execute` | Runs |
| --- | --- | --- |
| queries a database or uses a secret | a plain function | in your route |
| uses browser APIs or client stores | a function whose body starts with `"use client"` | in the browser |
| changes React component state | `stubTool()`, plus `useAuiToolOverrides` in the component | in the browser |
| needs an answer that only the user has | `humanTool()` | in `render`, which calls `addResult` |
| is hosted by the model provider, such as web search | `providerTool({ providerId, args })` | at the provider |
| is already defined by another backend, graph or MCP server | `externalTool()`, for its renderer only | elsewhere |

For the tools of an MCP server you choose, use `defineMcpToolkit` in [mcp-server.md](./references/mcp-server.md). An action the server performs but the user must allow is a backend tool with an approval gate, not a human tool: see [human-in-loop.md](./references/human-in-loop.md).

## Set up a toolkit

This is the complete path for Next.js with the AI SDK. The Vite, Expo and no-backend variants are in [toolkits.md](./references/toolkits.md).

### 1. Add the build plugin

```bash
npm install @assistant-ui/next
```

```ts title="next.config.ts"
import { withAui } from "@assistant-ui/next";

export default withAui({});
```

Pass your existing Next config to `withAui` and restart the dev server.

### 2. Write the toolkit

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";
import { findOrder } from "@/lib/orders";
import { OrderCard } from "./order-card";

export default defineToolkit({
  get_order: {
    description: "Look up an order by its id.",
    parameters: z.object({ orderId: z.string() }),
    execute: async ({ orderId }) => findOrder(orderId),
    render: OrderCard,
  },
  copy_to_clipboard: {
    description: "Copy text to the user's clipboard.",
    parameters: z.object({ text: z.string() }),
    execute: async ({ text }) => {
      "use client";
      await navigator.clipboard.writeText(text);
      return { copied: true };
    },
    renderText: {
      running: "Copying",
      complete: ({ result }) => (result?.copied ? "Copied" : "Could not copy"),
    },
  },
});
```

```tsx title="app/order-card.tsx"
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";

type Order = { id: string; status: string };

export const OrderCard: ToolCallMessagePartComponent<
  { orderId: string },
  Order
> = ({ args, result, status, isError }) => {
  if (status.type === "incomplete" || isError) return <p>Lookup failed</p>;
  if (!result) return <p>Looking up {args.orderId ?? "the order"}</p>;
  return (
    <p>
      Order {result.id}: {result.status}
    </p>
  );
};
```

### 3. Mount it

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import toolkit from "./toolkit";

export function Assistant() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({ tools: Tools({ toolkit }) });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

### 4. Give the model the tools

In a route handler the same import resolves to the server build.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { AISDKToolkit, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import toolkit from "../../toolkit";

const aiToolkit = new AISDKToolkit({ toolkit });

export async function POST(req: Request) {
  const {
    messages,
    system,
    tools,
  }: { messages: UIMessage[]; system?: string; tools?: FrontendTools } =
    await req.json();

  const aiSDKTools = await aiToolkit.tools({ frontend: tools ?? {} });

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

## Rules

- **Build the tool set once and pass it to both calls.** `convertToModelMessages(messages, { tools })` needs it to run `toModelOutput` on results from earlier turns. Without it those results reach the model as plain JSON.
- **Two loops continue a chat after a tool.** Tools that run in the route continue inside `streamText`, which stops after one step unless you set `stopWhen`. Tools that finish in the browser continue only when the client sends another request, which `sendAutomaticallyWhen` decides. Its default is never.
- **The route must import the compiled file.** The client build does not upload the schemas of compiled frontend, stub and human tools, because it expects the server build to supply them. A route that only calls `frontendTools(tools)` never sees them.
- **Write executors inline.** `execute: importedFunction` always compiles as a backend tool, even if that function starts with `"use client"`.
- **Mount `Tools` once, near the runtime.** Merge toolkits by spreading them, because two mounts that define the same name throw. Pass a toolkit from module scope or `useMemo`, since a new object re-registers every tool.
- **Treat the request body as untrusted.** `messages`, `system` and `tools` come from the browser. Check permissions inside `execute` or in the route, never in the prompt.
- **Set `TOOL_APPROVAL_SECRET` on every route with server tools,** also when no tool asks for approval. `messages` can contain an approved call that the model never made, and without the secret the AI SDK runs it with the client's input. Use a random string of 32 or more characters, the same on every instance.

## Ask the user

| The user | Use | The renderer calls |
| --- | --- | --- |
| supplies the result (a date, a choice, a form) | `execute: humanTool()` | `addResult(result)` |
| answers a question in the middle of browser code | `await human(payload)` in a frontend `execute` | `resume(value)` |
| allows or denies something the server will do | `toolApproval` on `streamText` | `respondToApproval({ approved })` |

An approval answer needs its own predicate, `lastAssistantMessageIsCompleteWithApprovalResponses`. [human-in-loop.md](./references/human-in-loop.md) has all three in full.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| `humanTool() has no runtime implementation`, or the same for `stubTool`, `externalTool`, `providerTool` | The file was not compiled. Add the plugin and make `"use generative"` the first statement |
| The model never calls a frontend or human tool | The route does not import the toolkit through `AISDKToolkit`. With no backend of your own, compile with `backendless` |
| The tool runs in the browser, then the chat stops | `sendAutomaticallyWhen` is not set |
| A server tool runs, then the assistant says nothing | `stopWhen` is missing in the route |
| The model keeps calling server tools past `isStepCount(n)` | `lastAssistantMessageIsCompleteWithToolCalls` also matches a server call that ended the last allowed step, so the client starts another request. Cap the requests per turn on the server |
| `You tried to define a tool with the name X, but it already exists.` | Two `Tools` mounts or two override components define the same name |
| The default card shows instead of your renderer | The key differs from the model-visible name (including an MCP `prefix`), or a nested `tools` scope hides the outer one |
| `@assistant-ui/next/bundler-redirect is internal` | The app builds with webpack. The plugin needs Turbopack for plain imports |

To see what is registered, read `useAuiState((s) => s.modelContext.toolNames)`.

## References

- [toolkits.md](./references/toolkits.md): compile rules, every tool kind in code, multi-modal results, other bundlers, apps without a backend, compiler errors.
- [tool-ui.md](./references/tool-ui.md): the renderer's props, statuses, streaming arguments, renderer order, renderers that need component state.
- [human-in-loop.md](./references/human-in-loop.md): human tools, `human()` pauses, approval gates, options and questions.
- [mcp-server.md](./references/mcp-server.md): giving the model tools from MCP servers you choose.
- [mcp-apps.md](./references/mcp-apps.md): rendering an MCP tool's `ui://` widget in the thread.
- [webmcp.md](./references/webmcp.md): publishing frontend tools to the user's browser agent.
- [multi-agent.md](./references/multi-agent.md): showing a sub-agent's conversation inside its tool call.

## Related skills

- [react-mcp](../react-mcp/SKILL.md): MCP servers the end user adds and signs in to.
- [generative-ui](../generative-ui/SKILL.md): UI the model composes from components you ship.
- [copilots](../copilots/SKILL.md): app state that the model can read and edit without a hand-written tool.
- [elements](../elements/SKILL.md): `ToolFallback`, `ToolGroup`, `ApprovalCard` and other ready-made cards.
- [update](../update/SKILL.md): moving code that uses `makeAssistantTool` or `useAssistantToolUI` to a toolkit.
