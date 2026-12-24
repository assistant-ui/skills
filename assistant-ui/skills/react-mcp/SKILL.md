---
name: react-mcp
description: "Lets end users connect, sign in to and remove MCP servers from inside an assistant-ui app, with the browser-side client in @assistant-ui/react-mcp. Use when mounting McpManagerResource, declaring defineConnector presets, storing servers and tokens, building the OAuth callback page, rendering McpConfigDialog or the McpServerPrimitive, McpAddFormPrimitive and McpElicitationPrimitive parts, or debugging connections, approvals and tools that never reach the model. For MCP servers the developer picks and the backend calls, use tools; for the chat runtime itself, use setup."
license: MIT
---

# User-managed MCP servers

`@assistant-ui/react-mcp` runs an MCP client in the browser. Users connect servers, and each connected server's tools join the chat as frontend tools.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Is this the right side?

| | User-managed (this skill) | Server-side ([tools](../tools/SKILL.md)) |
| --- | --- | --- |
| Who picks the server | the end user | you |
| Where the client runs | the browser | your route |
| Credentials | the user's own, held by the browser | yours, in server environment variables |
| Transports | Streamable HTTP | HTTP, SSE, stdio |
| The server must | allow your origin with CORS | be reachable from your backend |
| Approval | asks before each call by default | `toolApproval` in the route |

Use the server side for a fixed set of servers with your own keys. A token in a connector's config ships to every visitor. An app can use both.

## Set it up

This continues from an app with a chat route and the `Thread` element.

### 1. Install the package and the dialog

```bash
npm install @assistant-ui/react-mcp
npx shadcn@latest add @assistant-ui/mcp-config
```

The command needs the `@assistant-ui` entry in `components.json`, or a Base UI project gets the Radix version; see [elements](../elements/SKILL.md#install).

### 2. Mount the manager next to the runtime

```tsx title="app/providers.tsx"
"use client";

import type { ReactNode } from "react";
import { AssistantRuntimeProvider, AuiConfig } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { defineConnector, McpManagerResource } from "@assistant-ui/react-mcp";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";

const connectors = [
  defineConnector({
    id: "issues",
    name: "Issue tracker",
    url: "https://mcp.example.com/mcp",
    auth: { type: "oauth", scopes: ["read"] },
  }),
];

export function Providers({ children }: { children: ReactNode }) {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const config = AuiConfig({
    mcp: McpManagerResource({ connectors, connectionTimeout: 15_000 }),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

A connector is a preset that users can connect but not remove. Servers that users add themselves are custom servers. If the app has a toolkit, add `tools: Tools({ toolkit })` to the same `AuiConfig`.

### 3. Forward the uploaded tools in the route

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

export async function POST(req: Request) {
  const { messages, tools }: { messages: UIMessage[]; tools?: FrontendTools } =
    await req.json();

  const aiSDKTools = frontendTools(tools ?? {});

  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

A route that uses `AISDKToolkit` gets the same with `await aiToolkit.tools({ frontend: tools ?? {} })`.

### 4. Add the OAuth callback page

```tsx title="app/mcp/callback/page.tsx"
"use client";

import { useRouter } from "next/navigation";
import { McpOAuthCallback } from "@assistant-ui/react-mcp";
import { Providers } from "../../providers";

function Callback() {
  const router = useRouter();

  return (
    <McpOAuthCallback onComplete={() => router.replace("/")}>
      {({ status, error }) => <p>{error ? error.message : status}</p>}
    </McpOAuthCallback>
  );
}

export default function CallbackPage() {
  return (
    <Providers>
      <Callback />
    </Providers>
  );
}
```

### 5. Render the dialog

```tsx title="app/page.tsx"
import { McpConfigDialog } from "@/components/assistant-ui/elements/mcp-config.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { Providers } from "./providers";

export default function Page() {
  return (
    <Providers>
      <main className="flex h-dvh flex-col">
        <McpConfigDialog />
        <div className="min-h-0 flex-1">
          <Thread />
        </div>
      </main>
    </Providers>
  );
}
```

## Rules

- **Tool names.** The model sees `serverId__toolName`, or a hashed alias when that name is longer than 64 characters or has unusual characters. Never build the name by hand: use `getMcpToolName(serverId, toolName)`.
- **Every call asks the user first.** The thread's default tool card shows Allow and Deny. Set `requireApproval: false` on a connector only when you trust the server. The prompt is a `human()` pause, so it needs a runtime that supports it. `LocalRuntime` does not.
- **`aui.mcp.server({ id }).callTool()` does not ask.** Confirm with the user yourself where it matters.
- **HTTPS is required** for `bearer` and `oauth` servers, except on loopback hosts such as `localhost`.
- **Servers can ask for input.** Form elicitation is on by default, and the call waits until your UI answers. Render the form from [ui.md](./references/ui.md) or set `elicitation: false`.
- **The default storage is `localStorage` in plain text.** Before production, read the storage part of [setup.md](./references/setup.md).

SSE and stdio servers, prompts, sampling, automatic reconnects and per-tool switches are not supported.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| Connected, but the model never calls the tools | The route ignores `tools` from the body |
| A tool runs, then the chat stops | `sendAutomaticallyWhen` is missing |
| The connection fails with a network error and a CORS message in the console | The MCP server does not allow your origin. Ask its owner, or call it from your backend with [tools](../tools/SKILL.md) |
| A connector id error about `__` or duplicates | Ids must be unique and must not contain `__` |
| `Different MCP tools map to the tool name` | Two servers' names collide and neither tool is registered. Change a connector id |
| `You tried to define a tool with the name …, but it already exists.` | A toolkit entry uses the name of an MCP tool. Render it through `ToolFallback` instead, as in [ui.md](./references/ui.md) |
| The browser agent can call these tools too | The app also uses WebMCP, whose default filter includes them. Filter them out |

## References

- [setup.md](./references/setup.md): connector and manager options, storage, switching users, state and methods, reading resources.
- [oauth.md](./references/oauth.md): auth types, the sign-in flow, redirect addresses, static clients, connection states and error messages.
- [ui.md](./references/ui.md): the dialog, your own server cards and add form, elicitation forms, custom tool cards.

## Related skills

- [tools](../tools/SKILL.md): your own tools, and MCP servers your backend calls.
- [elements](../elements/SKILL.md): the `mcp-config` dialog and other copied components.
- [setup](../setup/SKILL.md): the chat runtime and route this builds on.
