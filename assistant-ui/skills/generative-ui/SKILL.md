---
name: generative-ui
description: "Lets a model or backend compose UI in an assistant-ui thread at runtime. Use for the render_spec and present tools, toSpecCatalog, createSpecToolkit, createWidgetToolkit, JSONGenerativeUI, defaultGenerativeUILibrary, promptUser, MessagePrimitive.GenerativeUI, sandboxed show_widget HTML from generative-frame, A2UI surfaces, OpenUI, and converting a UI tree to Slack Block Kit or Teams Adaptive Cards. Also when the model never calls present, a generated Card stays blank, or the chat stops after drawing UI. For a renderer tied to one known tool use the tools skill; for prebuilt components use elements."
license: MIT
---

# assistant-ui Generative UI

You ship a set of components and something else decides at runtime how to arrange them: the model through a tool call, or your backend through a message part. `@assistant-ui/generative-ui` holds the component vocabulary and `generative-frame` holds spec mode and the sandboxed frame.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick the pattern

Decide by who arranges the UI and whether model-written code has to run.

| Situation | Use |
| --- | --- |
| The answer is read once, such as an explanation or a short list | Plain Markdown. Add no tool |
| One tool whose arguments and result you already know | A `render` on that tool: [tools](../tools/SKILL.md) |
| The model arranges your components: dashboards, comparisons, plans, forms | **Spec mode** (`render_spec`), the default for new apps |
| Same, but the UI must pause the run and return the user's answer as the tool result | **`promptUser()`** from `JSONGenerativeUI` |
| An AG-UI or A2A agent streams A2UI surfaces | The **`present`** tool as renderer: [a2ui-openui.md](./references/a2ui-openui.md) |
| A calculator, simulation, game, or a visual your components cannot draw | **Frame mode** (`show_widget`), model-written HTML in a sandbox: [generative-frame.md](./references/generative-frame.md) |
| Your backend decides the tree and emits it as a message part | `MessagePrimitive.GenerativeUI` with an allowlist: [renderers.md](./references/renderers.md) |
| A LangGraph graph pushes `ui_message` events | `makeAssistantDataUI`, see [LangGraph generative UI](https://www.assistant-ui.com/docs/runtimes/langgraph/generative-ui) |
| The app already uses OpenUI's component kit | The third-party `@openuidev/assistant-ui`: [a2ui-openui.md](./references/a2ui-openui.md) |

Spec mode and `present` draw the same 35 components. In spec mode the model streams a flat spec as JSON Patch lines, so elements appear one by one, controls can share state, and validation errors go back to the model as the tool result. `present` takes one nested JSON tree with no state and no validation result. Both run no model-written code.

Of the model-composed formats, React Native supports spec mode only: `present` renders DOM elements and frames need a browser. Vue has spec mode through `@assistant-ui/generative-ui/vue`; see the [vue](../vue/SKILL.md) skill. Solid and Svelte have neither.

## Spec mode with sandboxed widgets

This setup gives the model both `render_spec` and the frame tools, plus the rules for choosing between Markdown, a spec, and a widget.

```bash
npm install @assistant-ui/generative-ui generative-frame zod
npx shadcn@latest add @assistant-ui/generative-ui
```

The shadcn command needs the `@assistant-ui` entry in `components.json`, or a Base UI project gets the Radix version; see [elements](../elements/SKILL.md#install).

The second command installs the vocabulary stylesheet and `styledGenerativeUILibrary`, which adds a Markdown renderer and drawn diagrams and maps to the default library.

```tsx title="app/generative-ui.tsx"
"use client";

import {
  createWidgetToolkit,
  useWidgetInstructions,
} from "generative-frame/assistant-ui";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui";
import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { styledGenerativeUILibrary } from "@/components/assistant-ui/elements/generative-ui";

const { catalog, components } = toSpecCatalog(styledGenerativeUILibrary, {
  actions: {
    approve_order: {
      description: "Approves the order in `orderId`.",
      params: {
        type: "object",
        properties: { orderId: { type: "string" } },
        required: ["orderId"],
      },
    },
  },
});

export const generativeUI = createWidgetToolkit({
  spec: createSpecToolkit(catalog, {
    components,
    handlers: {
      approve_order: (params) =>
        fetch(`/api/orders/${params["orderId"]}/approve`, { method: "POST" }),
    },
  }),
});

export function GenerativeUIInstructions() {
  useWidgetInstructions(generativeUI.tools);
  return null;
}
```

```tsx title="app/MyRuntimeProvider.tsx"
"use client";

import type { ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { GenerativeUIInstructions, generativeUI } from "./generative-ui";

export function MyRuntimeProvider({ children }: { children: ReactNode }) {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({
    tools: Tools({ toolkit: generativeUI.toolkit }),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <GenerativeUIInstructions />
      {children}
    </AssistantRuntimeProvider>
  );
}
```

These tools run in the browser and upload their schemas with each request. The route only forwards them, and passes on `system`, which carries the instructions:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = { ...frontendTools(tools ?? {}) };

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

The instructions carry the whole catalog, about 23,000 characters for the default vocabulary, on every request. To load it on demand instead, call `useWidgetInstructions(generativeUI.tools, { preload: { modules: [] } })`; the model then calls `read_me` before its first spec.

## The `present` and `prompt_user` tools

Use these for A2UI, for UI that must return an answer to the run, or when you want one tool and no `generative-frame` dependency. They are declared in a `"use generative"` file as literal calls on a top-level `JSONGenerativeUI` instance, so the project needs the compiler plugin (`withAui` from `@assistant-ui/next`, `aui()` from `@assistant-ui/vite`), described in [tools](../tools/SKILL.md).

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import {
  JSONGenerativeUI,
  createActionRegistry,
  defaultGenerativeUILibrary,
} from "@assistant-ui/generative-ui/react";

const generative = new JSONGenerativeUI({
  library: defaultGenerativeUILibrary,
  actions: createActionRegistry({
    submit_answers: ({ payload }) => payload["$input"],
  }),
});

export default defineToolkit({
  present: generative.present({ display: "standalone" }),
  prompt_user: generative.promptUser(),
});
```

Register it with `Tools({ toolkit })` and the same `sendAutomaticallyWhen` as above. Two things differ from spec mode:

1. **The client does not upload these schemas.** The route has to import the toolkit. In the route above, replace the `frontendTools` line with the two below; it still forwards uploaded tools, so one route serves both setups.

   ```ts
   import { AISDKToolkit } from "@assistant-ui/ai-sdk";
   import toolkit from "@/app/toolkit";

   const aiToolkit = new AISDKToolkit({ toolkit });

   // inside POST
   const aiSDKTools = await aiToolkit.tools({ frontend: tools });
   ```

2. **The schema never mentions your action types.** Name them in the instructions, or the model invents its own and the clicks do nothing, for example: "In `prompt_user`, set `_action: { "type": "submit_answers" }` on the `Form`."

To offer both setups, merge the toolkits as `{ ...toolkit, ...generativeUI.toolkit }` in a client module at module scope.

## Rules

- Create toolkits and catalogs at module scope. A new toolkit object on each render re-registers every tool.
- Treat every prop, action payload, and URL as model output. Check action params in the handler, and pass `imageOrigins` when the app handles private data, because loading a model-chosen image URL can leak what the model has read.
- Handlers in a `"use generative"` file ship in the server bundle too, so keep browser-only imports out of them.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| The UI renders, then the chat stops | These tools resolve in the browser, and only the client can continue the run. Set `sendAutomaticallyWhen` on `useChatRuntime` |
| The model never calls `present` | Its schema is not uploaded. Import the toolkit in the route through `AISDKToolkit`, or build with `backendless` when no server of yours does ([tools](../tools/SKILL.md)) |
| A `present` card is blank until the call ends | Only `Text`, `Caption`, and `Markdown` render while arguments stream, and a component that waits hides everything inside it. Use spec mode when the UI should appear piece by piece |
| Part of a `present` tree is missing | An unknown `_type` renders nothing and logs an error in development. A component that throws also renders nothing |
| `Markdown` shows raw source, or `Diagram` and `Map` show text | The default library ships no renderers for them. Use `styledGenerativeUILibrary`: [tokens.md](./references/tokens.md) |
| Buttons in a `present` tree do nothing | The model used an action `type` you did not register, which logs a warning in development. List the types in the instructions: [actions.md](./references/actions.md) |
| A `generative-ui` message part shows nothing | The stock `Thread` skips that part type. Wire the primitive: [renderers.md](./references/renderers.md) |

## References

- [vocabulary.md](./references/vocabulary.md): all 35 components with props and form constraints, and how to add your own
- [actions.md](./references/actions.md): buttons and controls that call your code, `$field` references, `prompt_user` results, confirmation
- [generative-frame.md](./references/generative-frame.md): sandboxed widgets, their security model, spec mode with your own catalog, server execution, React Native
- [renderers.md](./references/renderers.md): backend-emitted parts, Slack, and Microsoft Teams
- [tokens.md](./references/tokens.md): token values, theme variables, CSS hooks, and the styled library
- [a2ui-openui.md](./references/a2ui-openui.md): A2UI surfaces over AG-UI or A2A, and the OpenUI integration

## Related skills

- [tools](../tools/SKILL.md): toolkits, the compiler, and a renderer for one known tool
- [copilots](../copilots/SKILL.md): state that both the user and the model keep editing, and artifacts
- [elements](../elements/SKILL.md): installing styled components
