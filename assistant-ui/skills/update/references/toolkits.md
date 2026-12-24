# Move tool registrations to a toolkit

`makeAssistantTool`, `useAssistantTool`, `makeAssistantToolUI` and `useAssistantToolUI` still work in 0.16 and are deprecated. A toolkit replaces all four with one map from tool name to contract, executor, and renderer.

## Contents

- [Pick a path](#pick-a-path)
- [Mapping](#mapping)
- [Move one tool](#move-one-tool)
- [Update the route](#update-the-route)
- [Renderers for tools that run elsewhere](#renderers-for-tools-that-run-elsewhere)
- [Tools that use component state](#tools-that-use-component-state)
- [Legacy interactables](#legacy-interactables)

## Pick a path

| | Plain toolkit | `"use generative"` toolkit |
| --- | --- | --- |
| Build plugin | None | `withAui` for Next.js, `aui()` for Vite, `withAui` for Metro |
| The model learns the schema from | The client, which uploads it on every request | The server build of the same file |
| Route | Stays as it is, with `frontendTools(tools)` | Must import the toolkit through `AISDKToolkit` |

Move to a plain toolkit first when you want a small, safe change. Choose `"use generative"` for new code or when you own the route.

## Mapping

| Old | In a toolkit |
| --- | --- |
| `toolName` | The key |
| `description`, `parameters`, `render`, `renderText`, `display`, `disabled`, `providerOptions` | The same fields on the entry |
| `execute` that runs in the browser | Plain: `type: "frontend"`. Generative: a body that starts with `"use client"` |
| `type: "human"`, `hitl()`, `hitlTool()` | Plain: `type: "human"`. Generative: `execute: humanTool()` |
| `makeAssistantToolUI`, `useAssistantToolUI` | Plain: `{ type: "backend", render }`. Generative: `execute: externalTool()` with `render` |
| `useAssistantTool` with a closure over state | Plain: `type: "frontend"` without `execute`. Generative: `execute: stubTool()`. Both with `useAuiToolOverrides` |
| Mounting or unmounting a tool component to switch the tool on or off | `useAuiToolOverrides({ name: { disabled: true } })` |
| A renderer that closes over props or state | `useInlineRender` |

In a `"use generative"` file, never write `type`. The compiler infers it from `execute`.

## Move one tool

```tsx
// Before
const WeatherTool = makeAssistantTool({
  toolName: "get_weather",
  description: "Get the current weather for a city.",
  parameters: z.object({ city: z.string() }),
  execute: async ({ city }) => fetchWeather(city),
  render: ({ args, result }) => (
    <WeatherCard city={args.city} weather={result} />
  ),
});

<AssistantRuntimeProvider runtime={runtime}>
  <WeatherTool />
  <Thread />
</AssistantRuntimeProvider>;
```

```tsx title="app/toolkit.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";

export const toolkit = defineToolkit({
  get_weather: {
    type: "frontend",
    description: "Get the current weather for a city.",
    parameters: z.object({ city: z.string() }),
    execute: async ({ city }) => fetchWeather(city),
    render: ({ args, result }) => (
      <WeatherCard city={args.city} weather={result} />
    ),
  },
});
```

Register it once, on the runtime provider, and delete the tool components:

```tsx title="app/chat.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { toolkit } from "./toolkit";

export function Chat() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({ tools: Tools({ toolkit }) });
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}
```

To go on to the generative form, change the directive to `"use generative"`, make it the default export, drop `type`, and start the `execute` body with `"use client"`. Then add the build plugin and update the route. [tools](../../tools/SKILL.md) has the current setup.

When every tool is moved, search for `makeAssistantTool` and `useAssistantTool`. Keeping an old registration next to a toolkit entry of the same name throws an error that the tool already exists.

## Update the route

Only for the generative form. The compiled client stops uploading the schemas of its frontend and human tools, because it expects the server to import the same file. A route that still relies on `frontendTools(tools)` alone never tells the model about them, and the symptom is a tool that is never called.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { AISDKToolkit } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from "ai";
import toolkit from "../../toolkit";

const aiToolkit = new AISDKToolkit({ toolkit });

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = await aiToolkit.tools({ frontend: tools });

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

Merge other server tools into `aiSDKTools` before both uses. If no server of yours can import the file, set the plugin option `backendless: true` so the client keeps uploading schemas.

## Renderers for tools that run elsewhere

A tool run by your backend, an MCP server, or LangGraph only needs its renderer on the client. The key must equal the tool name:

```tsx title="app/toolkit.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";

export const toolkit = defineToolkit({
  web_search: {
    type: "backend",
    render: ({ args, result }) => (
      <SearchResults query={args.query} results={result?.results ?? []} />
    ),
  },
});
```

## Tools that use component state

A toolkit entry cannot close over state. Split the tool: the entry declares the contract, and the component that owns the state supplies the executor. In a `"use generative"` file the entry says `execute: stubTool()`. In a plain toolkit leave `execute` out, because `stubTool()` throws in a file that is not compiled.

```tsx title="app/task-board.tsx"
import { useAuiToolOverrides } from "@assistant-ui/react";
import { useState } from "react";

export function TaskBoard() {
  const [tasks, setTasks] = useState<string[]>([]);
  useAuiToolOverrides({
    add_task: {
      execute: async ({ title }: { title: string }) => {
        setTasks((prev) => [...prev, title]);
        return { ok: true };
      },
    },
  });
  return (
    <ul>
      {tasks.map((task) => (
        <li key={task}>{task}</li>
      ))}
    </ul>
  );
}
```

`useAuiToolOverrides` is experimental and can change in any release. Its keys must stay the same after mount, and only one mounted component may override a given tool. The component has to sit under the provider that registers the toolkit.

## Legacy interactables

`Interactables()`, `useAssistantInteractable` and `useInteractableState` are deprecated and still exported.

| Old | Current |
| --- | --- |
| `interactables: Interactables()` | `unstable_interactables: unstable_Interactables()` |
| `aui.interactables` | `aui.unstable_interactables` |
| `useAssistantInteractable` with `useInteractableState` | One `unstable_useInteractable` call, which registers and returns the state |
| `useInteractableState` in a second component | `unstable_useInteractableState` |
| One tool per instance, `update_note_note-1` | One `update_note` tool with a required `id` |
| `selected`, `setSelected` | Ordinary state, such as a `selectedId` field |
| State in the system prompt | Snapshots on user messages, so the route must call `unstable_injectInteractableContext` from `@assistant-ui/ai-sdk` |

Mount only one of the two scopes, because both generate `update_{name}` tools. The missing route call is the usual reason that the model stops seeing the state after this migration. Current usage is in [copilots, interactables](../../copilots/references/interactables.md).
