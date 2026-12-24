# MCP Apps

An MCP server can attach a widget to a tool: an HTML resource with a `ui://` address. assistant-ui renders it in the thread, in a sandboxed iframe on its own origin, and connects it to the host with a JSON-RPC bridge. This builds on [mcp-server.md](./mcp-server.md): the model already reaches the server through your route.

- [How a call becomes a widget](#how-a-call-becomes-a-widget)
- [Set it up](#set-it-up)
- [Renderer options](#renderer-options)
- [Handlers](#handlers)
- [One app at a time with forPart](#one-app-at-a-time-with-forpart)
- [Several MCP servers](#several-mcp-servers)
- [Security](#security)
- [Gotchas](#gotchas)

## How a call becomes a widget

1. The tool definition carries `_meta.ui.resourceUri`, for example `ui://maps/result.html`.
2. `@ai-sdk/mcp` puts that pointer on the call, and `@assistant-ui/ai-sdk` exposes it as `part.mcp.app`.
3. The renderer asks a route of yours for the resource and mounts the HTML.
4. The widget calls tools and reads resources through the same route.

The model has no part in this, so it works with every provider. Tools of servers that the user connected in the browser never open a widget.

## Set it up

### One client for both routes

Create the client yourself instead of using `AISDKToolkit`. A server may list its UI tools only to a client that declares MCP Apps support, and `AISDKToolkit` does not declare it.

```bash
npm install @ai-sdk/mcp
```

```ts title="app/api/mcp-client.ts"
import {
  createMCPClient,
  mcpAppClientCapabilities,
  type MCPClient,
} from "@ai-sdk/mcp";

let clientPromise: Promise<MCPClient> | undefined;

export const getMcpClient = () => {
  clientPromise ??= createMCPClient({
    transport: { type: "http", url: process.env.MCP_SERVER_URL! },
    capabilities: mcpAppClientCapabilities,
  }).catch((error: unknown) => {
    clientPromise = undefined;
    throw error;
  });
  return clientPromise;
};
```

### The chat route

Tools whose `_meta.ui.visibility` is `["app"]` are for the widget only. `splitMCPAppTools` keeps them away from the model.

```ts title="app/api/chat/route.ts"
import { splitMCPAppTools } from "@ai-sdk/mcp";
import { openai } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { requireUser } from "@/lib/auth";
import { getMcpClient } from "../mcp-client";

export async function POST(req: Request) {
  await requireUser(req);
  const { messages, tools }: { messages: UIMessage[]; tools?: FrontendTools } =
    await req.json();

  const client = await getMcpClient();
  const { modelVisible } = splitMCPAppTools(await client.listTools());
  const aiSDKTools = {
    ...frontendTools(tools ?? {}),
    ...client.toolsFromDefinitions(modelVisible),
  };

  const result = streamText({
    model: openai("gpt-6-luna"),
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

### The host route

The renderer sends `POST { method, params }` with exactly these four methods. This route and the chat route run MCP tools for whoever calls them, so authenticate both. `requireUser` stands for your own session check.

```ts title="app/api/mcp-apps/route.ts"
import { readMCPAppResource } from "@ai-sdk/mcp";
import { requireUser } from "@/lib/auth";
import { getMcpClient } from "../mcp-client";

const isAppCallable = (meta: unknown) => {
  const { ui } = (meta ?? {}) as { ui?: { visibility?: string[] } };
  // MCP Apps defines a missing visibility as both model and app.
  return !ui?.visibility || ui.visibility.includes("app");
};

export async function POST(req: Request) {
  await requireUser(req);
  const { method, params } = await req.json();
  const client = await getMcpClient();

  switch (method) {
    case "mcp-apps/read-resource":
      return Response.json(
        await readMCPAppResource({ client, uri: params.uri }),
      );
    case "tools/call": {
      const { tools } = await client.listTools();
      const tool = tools.find((candidate) => candidate.name === params.name);
      if (!tool || !isAppCallable(tool._meta)) {
        return Response.json({ error: "Tool not callable" }, { status: 403 });
      }
      return Response.json(
        await client.callTool({
          name: params.name,
          arguments: params.arguments ?? {},
        }),
      );
    }
    case "resources/read":
      return Response.json(await client.readResource({ uri: params.uri }));
    case "resources/list": {
      const { serverId: _, ...listParams } = params ?? {};
      return Response.json(await client.listResources({ params: listParams }));
    }
    default:
      return Response.json({ error: "Unsupported method" }, { status: 400 });
  }
}
```

`readMCPAppResource` returns the `{ uri, mimeType, html, meta }` the renderer expects. `meta` is the resource's `_meta.ui`, which holds the content security policy. If your server declares `_meta.ui` only in `resources/list`, look the resource up there and add it as `meta`. `listTools()` returns one page, so follow `nextCursor` on a server that paginates.

### Mount the renderer

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  McpAppRenderer,
  McpAppsRemoteHost,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useChatRuntime();
  const config = AuiConfig({
    tools: Tools({
      mcpApp: McpAppRenderer({
        host: McpAppsRemoteHost({ url: "/api/mcp-apps" }),
        hostInfo: { name: "my-app", version: "1.0.0" },
        hostContext: { theme: "light" },
      }),
    }),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

Pass `toolkit` next to `mcpApp` when the app has one. A toolkit renderer for a tool's name wins over its widget.

## Renderer options

| Option | Effect |
| --- | --- |
| `host` | Required. `McpAppsRemoteHost({ url, headers, fetch })`, where `headers` can be a function |
| `hostInfo` | `{ name, version }` told to the widget |
| `hostContext` | `{ theme, displayMode, availableDisplayModes, ... }`. Changes reach the open widget |
| `handlers` | What the widget may ask the host to do, below |
| `maxHeight` | Limit for the widget's own resizing, in pixels. Default 800 |
| `fallback`, `loadingFallback`, `errorFallback` | Shown without an app, while loading, and on a load error. The last two default to `fallback` |
| `output` | Sends the widget something other than the tool result |
| `sandbox` | Iframe options such as extra `sandbox` flags, `className` and `style` |
| `forPart` | Options for a single call, below |

When the user switches account or workspace, give the host a key so that widgets reload: `withKey(workspaceId, McpAppsRemoteHost({ ... }))` with `withKey` from `@assistant-ui/tap`.

## Handlers

Two work without setup. `openLink` opens `http(s)` URLs in a new tab. `sendMessage` puts the text into the composer, after any draft, for the user to send. These need your code:

| Handler | Do |
| --- | --- |
| `requestDisplayMode({ mode })` | Change your layout to `inline`, `fullscreen` or `pip`, and return the mode you really applied |
| `updateModelContext(params)` | Store what the widget tells the model, if you want that |
| `allowedTools` | An array of tool names the widget may call. Others are rejected |
| `onInitialized`, `onSizeChange`, `onLog`, `onError`, `onRequestTeardown` | Observe the widget |

`callTool`, `readResource` and `listResources` always go to `host`. A widget learns which handlers exist when it mounts, so provide the same set on every render.

## One app at a time with forPart

One renderer serves every widget in the thread. `forPart(part)` returns options for a single call. Each value replaces the shared one, except `handlers`, which merge by key.

```tsx title="app/mcp-app-config.tsx"
"use client";

import {
  McpAppRenderer,
  McpAppsRemoteHost,
  type McpAppDisplayMode,
} from "@assistant-ui/react";
import { useState } from "react";

export function useMcpApp(theme: "light" | "dark") {
  const [modes, setModes] = useState<Record<string, McpAppDisplayMode>>({});

  const mcpApp = McpAppRenderer({
    host: McpAppsRemoteHost({ url: "/api/mcp-apps" }),
    forPart: (part) => ({
      hostContext: {
        theme,
        displayMode: modes[part.toolCallId] ?? "inline",
        availableDisplayModes: ["inline", "fullscreen"],
      },
      handlers: {
        requestDisplayMode: ({ mode }) => {
          const granted = mode === "fullscreen" ? "fullscreen" : "inline";
          setModes((all) => ({ ...all, [part.toolCallId]: granted }));
          return { mode: granted };
        },
      },
    }),
  });

  return { mcpApp, modes };
}
```

Your layout reads `modes` to place the widget. If moving it reparents the iframe, the widget reloads, so change its size and position with CSS.

## Several MCP servers

When `part.mcp.app.serverId` is set, every request to the host route carries `params.serverId`, and the route picks the client from it. AG-UI backends set it. Tools from `@ai-sdk/mcp` do not, so with several servers in an AI SDK route, choose the client by the resource address and the tool name. Never treat `serverId` as a URL: look it up in a fixed map.

With AG-UI, the backend attaches a widget through an `ACTIVITY_SNAPSHOT` event of type `mcp-apps`. The event shapes are in the [MCP Apps docs](https://www.assistant-ui.com/docs/tools/mcp-apps).

## Security

- The iframe runs on a separate origin with `allow-same-origin allow-scripts`, so it cannot reach your page. Add `allow-popups` only if the widget opens windows itself.
- The widget document gets a content security policy from `meta.csp`. Origins that are not listed in `connectDomains`, `resourceDomains`, `frameDomains` or `baseUriDomains` are blocked, and form submission always is.
- A widget can call any tool your host route allows. Limit it with `allowedTools` in the renderer and an allow list in the route.
- The frame loads from `scf.auiusercontent.com` by default. Allow it in your page's own `frame-src`, including subdomains.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| The normal tool card shows | `part.mcp.app` is missing: the tool has no `_meta.ui.resourceUri`, the address is not `ui://`, or the server hides UI tools from clients without `mcpAppClientCapabilities` |
| Nothing opens for an OpenAI Apps SDK server | Its pointer is `_meta["openai/outputTemplate"]`, which is not read. Copy it onto each result as in the [docs](https://www.assistant-ui.com/docs/tools/mcp-apps), and return its HTML with the MIME type `text/html;profile=mcp-app` yourself, because `readMCPAppResource` rejects other types |
| Your own component shows | A toolkit renderer has the same tool name |
| `expected a resource with non-empty string "uri" and "html" fields` | The host route returned empty HTML or another shape |
| `expected valid JSON` | The host route answered with a login page |
| Images or requests in the widget are blocked | The resource's `_meta.ui.csp` does not list the origin, or the route dropped `meta` |
| The widget stays on `loadingFallback` | A custom host object is new on every render. Keep its identity stable |
| `requestDisplayMode is not supported by this host` | No handler was given when the widget mounted |
