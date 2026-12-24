# Toolkits

How a `"use generative"` file compiles, each tool kind in code, and the setups that differ from the main recipe in [SKILL.md](../SKILL.md).

- [What the compiler accepts](#what-the-compiler-accepts)
- [What each build keeps](#what-each-build-keeps)
- [Provider and external tools](#provider-and-external-tools)
- [Executors that need React state](#executors-that-need-react-state)
- [Entry options](#entry-options)
- [Several files](#several-files)
- [Tools that depend on the request](#tools-that-depend-on-the-request)
- [Vite, TanStack Start and React Native](#vite-tanstack-start-and-react-native)
- [No server imports the toolkit](#no-server-imports-the-toolkit)
- [Toolkits without the compiler](#toolkits-without-the-compiler)
- [Other runtimes](#other-runtimes)
- [Compiler errors](#compiler-errors)

## What the compiler accepts

- `"use generative"` is the first statement. Only comments may come before it.
- The default export is a direct `defineToolkit({ ... })` or `defineMcpToolkit({ ... })` call. `export default toolkit` with a variable is an error.
- Every entry is an inline object literal with an `execute`. `get_order: orderTool` and `get_order: makeTool()` are errors. Spreads of other toolkits and entries such as `generative.present()` from the [generative-ui skill](../../generative-ui/SKILL.md) are allowed.
- `"use client"` is the first statement in the block body of the inline function. Anywhere else, or inside an imported function, it is ignored and the tool compiles as a backend tool.
- Frontend and stub tools need `render` or `renderText`, human tools need `render`, and external tools need `render` or `renderText`. Backend and provider tools may have none.

Only the default export crosses the file boundary on Next.js, so keep schemas and types that other files need in a plain `.ts` module:

```ts title="app/tools/schemas.ts"
import { z } from "zod";

export const getOrderParameters = z.object({ orderId: z.string() });
export type GetOrderArgs = z.infer<typeof getOrderParameters>;
```

`parameters` takes a schema that can convert itself to JSON Schema, such as a current Zod 4, or a plain JSON Schema object. Zod Mini schemas cannot convert themselves, so wrap them with `toJSONSchema` from `zod/mini`.

## What each build keeps

| Kind | Server build | Client build |
| --- | --- | --- |
| backend | schema, `execute`, `toModelOutput` | schema, renderer |
| frontend | schema, `toModelOutput` | schema, `execute`, `toModelOutput`, renderer |
| human | schema | schema, renderer |
| stub | schema, `toModelOutput` | schema, `toModelOutput`, renderer |
| provider | provider config | provider config, renderer |
| external | nothing | renderer and `display` |

The compiler also removes imports, helpers and top-level constants that only the dropped parts used, so `const db = createDb()` next to a backend tool does not reach the browser.

Three things do reach the browser: the `description`, `parameters` and `providerOptions` of backend tools, and a `defineMcpToolkit` call exactly as written, headers included. Keep secrets out of all of them. MCP servers with a token belong in a server-only module, as in [mcp-server.md](./mcp-server.md).

## Provider and external tools

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit, externalTool, providerTool } from "@assistant-ui/react";
import { TicketCard } from "./ticket-card";

export default defineToolkit({
  web_search: {
    execute: providerTool({
      providerId: "openai.web_search",
      args: { searchContextSize: "low" },
    }),
  },
  create_ticket: {
    execute: externalTool(),
    render: TicketCard,
  },
});
```

The `providerTool` argument must be an inline object of static, non-function values. An `externalTool()` entry only attaches a renderer. Its key must equal the name that the other system gives the model, and everything except the renderer and `display` is stripped.

## Executors that need React state

An executor that calls a `useState` setter cannot live in the compiled file. Declare the contract with `stubTool()`, then supply `execute` from a component that owns the state. `useAuiToolOverrides` is experimental and can change in any release.

```tsx title="app/board-toolkit.tsx"
"use generative";

import { defineToolkit, stubTool } from "@assistant-ui/react";
import { z } from "zod";

export default defineToolkit({
  add_task: {
    description: "Add a task to the board.",
    parameters: z.object({ title: z.string() }),
    execute: stubTool(),
    renderText: { running: "Adding a task", complete: "Board updated" },
  },
});
```

```tsx title="app/board-tools.tsx"
"use client";

import { useAuiToolOverrides } from "@assistant-ui/react";
import type { Dispatch, SetStateAction } from "react";

type Task = { id: string; title: string };

export function BoardTools({
  setTasks,
}: {
  setTasks: Dispatch<SetStateAction<Task[]>>;
}) {
  useAuiToolOverrides({
    add_task: {
      execute: async ({ title }: { title: string }) => {
        const task = { id: crypto.randomUUID(), title };
        setTasks((tasks) => [...tasks, task]);
        return task;
      },
    },
  });
  return null;
}
```

Render `<BoardTools setTasks={setTasks} />` below the provider that mounts the toolkit.

- An override merges field by field over the entry, and the hook always calls the latest closure, so nothing needs memoizing.
- Declare every key from the first render, because one added later is not picked up reliably. Two mounted overrides for one name throw.
- The model can call the tool while no override is mounted, because the server knows its schema. That call stays without a result, so keep the component mounted wherever the chat is.

If the goal is only to let the model edit a piece of state, an interactable generates the tool for you: see the [copilots skill](../../copilots/SKILL.md).

## Entry options

| Field | Effect |
| --- | --- |
| `display` | `"standalone"` keeps the call out of the collapsed tool group. Human tools are standalone by default, everything else is `"inline"` by default |
| `toModelOutput` | Turns the result into the content the model reads. `render` still gets the original result |
| `providerOptions` | Passed to the provider SDK as is, keyed by provider name, such as `{ anthropic: { deferLoading: true } }` |
| `disabled` | A static `true` removes the tool from the model on both builds |

Use `toModelOutput` when the model should see a file or an image instead of JSON:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";
import { loadPdf } from "@/lib/pdf";

export default defineToolkit({
  read_pdf: {
    description: "Read a PDF from the document store.",
    parameters: z.object({ documentId: z.string() }),
    execute: async ({ documentId }, { abortSignal }) =>
      loadPdf(documentId, { signal: abortSignal }),
    toModelOutput: ({ output }) => [
      { type: "text", text: `Contents of ${output.name}` },
      { type: "file", data: output.base64, mediaType: "application/pdf" },
    ],
  },
});
```

It returns text parts and file parts only, and it runs on later turns only when the route passes `{ tools }` to `convertToModelMessages`. When a tool that runs in the browser has a `toModelOutput`, its stored AI SDK output is `{ __aui_modelContent, value }`, so code of yours that reads saved messages must look in `value`.

The second argument of `execute` holds `toolCallId`, an `abortSignal` that fires when the user stops the run, and `human()`, which only works in the browser. On the server it throws.

Setting `disabled: true` through `useAuiToolOverrides` hides only tools that the client uploads. For a compiled tool the server still advertises the schema. A call to a browser tool then gets the error result `Tool "x" is disabled.`, and a server tool still runs. To withhold a compiled tool, decide in the route, as below.

## Several files

Give each file its own directive and default export, then spread the default imports:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import orderTools from "./tools/orders";
import searchTools from "@/tools/search";

export default defineToolkit({
  ...orderTools,
  ...searchTools,
});
```

Relative paths and `tsconfig` aliases resolve. Named imports, namespace imports and spreads from files without the directive are errors. When two fragments define the same name, the build warns and the later one wins.

## Tools that depend on the request

A backend `execute` receives no request, user or session. Define such a tool with the AI SDK, where it can close over them:

```ts title="app/api/chat/session-tools.ts"
import { tool } from "ai";
import { z } from "zod";
import { listInvoices } from "@/lib/billing";

export const sessionTools = (user: { id: string }) => ({
  list_invoices: tool({
    description: "List the current user's invoices.",
    inputSchema: z.object({ year: z.number().int() }),
    execute: async ({ year }) => listInvoices(user.id, year),
  }),
});
```

In the route, spread `...sessionTools(user)` after `...(await aiToolkit.tools({ frontend: tools ?? {} }))` and pass the merged set to both calls. Attach a renderer with an `externalTool()` entry of the same name. To withhold a tool from some users, leave it out of the set you build for them. `activeTools` only hides a tool from the model, and an approved call in the posted history still runs it.

Always spread uploaded tools first, because in the other order a client can replace a server tool and supply its result. `aiToolkit.tools()` merges in the safe order by itself: uploaded, MCP, provider, toolkit.

## Vite, TanStack Start and React Native

```ts title="vite.config.ts"
import { aui } from "@assistant-ui/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [aui()],
});
```

The position of `aui()` in `plugins` does not matter. TanStack Start server routes get the server build because Vite compiles them. A separate Node server started with `node` or `tsx` does not go through Vite: see the next section.

```js title="metro.config.js"
const { getDefaultConfig } = require("expo/metro-config");
const { withAui } = require("@assistant-ui/metro");

module.exports = withAui(getDefaultConfig(__dirname));
```

In React Native, import `defineToolkit` from `@assistant-ui/react-native`. The React Native build of `@assistant-ui/ai-sdk` does not export `AISDKToolkit`, so an Expo API route uses `frontendTools` and the app compiles with `backendless`.

On Next.js, plain imports of a generative file need Turbopack. A webpack build has to import `./toolkit?generative-env=server` in the route and `./toolkit?generative-env=client` in client code.

## No server imports the toolkit

The client build leaves out the schemas that the server build should supply. If no server of yours imports the compiled file, because the model runs in a hosted service, in a Python backend, or in a Node server that no plugin compiles, turn that off so the client uploads every frontend and human schema:

| Bundler | Option |
| --- | --- |
| Next.js | `withAui({ ...nextConfig, aui: { backendless: true } })` |
| Vite | `aui({ backendless: true })` |
| Metro | `withAui({ ...getDefaultConfig(__dirname), aui: { backendless: true } })` |

An AI SDK server then registers the uploaded schemas and its own tools:

```ts title="server/tools.ts"
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import { tool } from "ai";
import { z } from "zod";
import { findOrder } from "./orders";

export const buildTools = (uploaded: FrontendTools | undefined) => ({
  ...frontendTools(uploaded ?? {}),
  get_order: tool({
    description: "Look up an order by its id.",
    inputSchema: z.object({ orderId: z.string() }),
    execute: async ({ orderId }) => findOrder(orderId),
  }),
});
```

Backend executors in the toolkit file run nowhere in this setup. Define those tools on the server and keep an `externalTool()` entry for the renderer.

## Toolkits without the compiler

Outside a compiled file `defineToolkit` returns its argument unchanged. You write `type` yourself and use no marker functions. This is the simplest way to add renderers to tools a backend already has:

```tsx title="app/tool-renderers.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";
import { TicketCard } from "./ticket-card";

export const toolkit = defineToolkit({
  create_ticket: { type: "backend", render: TicketCard },
  set_theme: {
    type: "frontend",
    description: "Switch the page theme.",
    parameters: z.object({ theme: z.enum(["light", "dark"]) }),
    execute: async ({ theme }) => {
      document.documentElement.dataset.theme = theme;
      return { theme };
    },
    renderText: { running: "Switching theme", complete: "Theme updated" },
  },
});
```

The client uploads `set_theme`, and the route registers it with `frontendTools(tools ?? {})`. Never pass such an object to `AISDKToolkit`, which would run its browser executors on the server.

## Other runtimes

`Tools({ toolkit })` registers the same way on every runtime. What differs is who reads the schemas:

| Runtime | Schemas from the toolkit |
| --- | --- |
| AI SDK, data stream, assistant transport, AG-UI | sent with each request |
| `LocalRuntime` | handed to your adapter as `context.tools` |
| LangGraph, LangChain, Google ADK, A2A | not sent. Define the tools on the agent and use the toolkit for renderers |

Compiled frontend and human schemas are left out here too, so compile with `backendless` unless your server imports the file.

## Compiler errors

Messages start with `[assistant-ui/use-generative]` and the file name.

| Message contains | Fix |
| --- | --- |
| `must be the first statement of the file` | Move the directive above every import and above `"use client"` |
| `the default export must be defineToolkit({ ... })` | Export the call directly, without a variable or a bare object |
| `must declare an execute` | Add an executor or one of the marker functions |
| `must declare a render` | Add the renderer. For a frontend tool without UI, use `renderText` |
| `cannot be ...; use an inline object literal` | Write the entry inline, or spread a toolkit the compiler can see |
| `a namespace import ... can't be spread` | Import the default export |
| `config for "x" duplicates` | A field is both on the entry and in `providerTool(...)`. Keep it in the config |
| `requires @assistant-ui/x-generative-compiler` | Update `@assistant-ui/next`, `vite` or `metro` together with `@assistant-ui/react` |
