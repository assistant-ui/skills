# Server-side MCP

Gives the model the tools of MCP servers that you choose. The MCP client runs in your route, so credentials stay on the server, and the calls reach the browser as ordinary backend tool calls.

- [Which MCP feature](#which-mcp-feature)
- [Declare the servers](#declare-the-servers)
- [The route](#the-route)
- [Render the calls](#render-the-calls)
- [Choose, rename and gate tools](#choose-rename-and-gate-tools)
- [Connection lifetime](#connection-lifetime)
- [Without a toolkit](#without-a-toolkit)
- [Gotchas](#gotchas)

## Which MCP feature

| Goal | Use |
| --- | --- |
| The model uses servers you picked | this file |
| End users add and sign in to their own servers | the [react-mcp skill](../../react-mcp/SKILL.md); its client runs in the browser |
| An MCP tool's HTML widget shows in the thread | [mcp-apps.md](./mcp-apps.md), on top of this file |
| The user's browser agent calls your app's tools | [webmcp.md](./webmcp.md) |

## Declare the servers

Put them in a module that only server code imports. `@ai-sdk/mcp` comes with `@assistant-ui/ai-sdk`, so there is nothing to install.

```ts title="app/mcp-toolkit.ts"
import "server-only";
import { defineMcpToolkit } from "@assistant-ui/react";

export const mcpToolkit = defineMcpToolkit({
  github: {
    server: {
      type: "http",
      url: process.env.GITHUB_MCP_URL!,
      headers: { Authorization: `Bearer ${process.env.GITHUB_MCP_TOKEN}` },
      connectionTimeout: 10_000,
    },
    prefix: "github_",
  },
});
```

Each key names a connection and appears in error messages. The server supplies the tool names. An entry without options can be the server config itself.

| `type` | Fields |
| --- | --- |
| `http` (Streamable HTTP) or `sse` | `url`, `headers`, `redirect`, `connectionTimeout` |
| `stdio` (a local process; not on edge or worker runtimes) | `command`, `args`, `env`, `cwd`, `connectionTimeout` |

`connectionTimeout` is in milliseconds and covers connecting plus listing tools. There is none by default, so a server that hangs stalls the chat. HTTP redirects are refused unless `redirect` is `"follow"`.

You can also spread `...defineMcpToolkit({ ... })` into a `"use generative"` toolkit. Do that only when the config holds no secret and no `process.env`, because the client build keeps the call exactly as written.

## The route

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
import { mcpToolkit } from "../../mcp-toolkit";
import toolkit from "../../toolkit";

export async function POST(req: Request) {
  const { messages, tools }: { messages: UIMessage[]; tools?: FrontendTools } =
    await req.json();

  const aiToolkit = new AISDKToolkit({
    toolkit: { ...toolkit, ...mcpToolkit },
  });
  const close = () => aiToolkit.close();

  try {
    const aiSDKTools = await aiToolkit.tools({ frontend: tools ?? {} });

    const result = streamText({
      model: openai("gpt-6-luna"),
      messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
      tools: aiSDKTools,
      stopWhen: isStepCount(10),
      experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
      abortSignal: req.signal,
      onEnd: close,
      onAbort: close,
      onError: async ({ error }) => {
        console.error(error);
        await close();
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream }),
    });
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}
```

`onEnd` does not run when the model call fails before its first step finishes, so `onError` closes too. Closing twice is harmless.

The route calls the MCP server with your token for whoever posts to it. Authenticate the user before you deploy, give the token only the scopes the chat needs, and gate tools that change something as shown [below](#choose-rename-and-gate-tools).

## Render the calls

`ToolFallback` shows every call without setup. For your own renderer, add an `externalTool()` entry to the toolkit the client mounts. The key is the model-visible name, prefix included:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit, externalTool } from "@assistant-ui/react";
import { IssueCard } from "./issue-card";

export default defineToolkit({
  github_get_issue: {
    execute: externalTool(),
    render: IssueCard,
  },
});
```

The result is the raw MCP `CallToolResult`, not the object inside it:

```tsx title="app/issue-card.tsx"
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";

type Issue = { title: string; url: string };
type McpResult = {
  content: { type: string; text?: string }[];
  structuredContent?: Issue;
  isError?: boolean;
};

export const IssueCard: ToolCallMessagePartComponent<
  { repo: string; number: number },
  McpResult
> = ({ args, result }) => {
  if (!result) return <p>Loading issue {args.number}</p>;
  if (result.isError) return <p>{result.content[0]?.text ?? "Failed"}</p>;
  const issue = result.structuredContent;
  return issue ? (
    <a href={issue.url}>{issue.title}</a>
  ) : (
    <p>{result.content[0]?.text}</p>
  );
};
```

`structuredContent` is present only if the server sends it. Otherwise parse the text parts of `content`.

## Choose, rename and gate tools

| Option next to `server` | Effect |
| --- | --- |
| `prefix` | Put in front of every tool name as is, so include the separator |
| `disabled` | Skips the server. No connection is opened |
| `tools: { delete_repo: { disabled: true } }` | Hides single tools. Keys are the original names, without the prefix |

`tools` is a deny list, so a tool that the server adds later reaches the model. For anything with side effects, require approval by name or by pattern:

```ts title="lib/mcp-approval.ts"
import type { ToolApprovalConfiguration, ToolSet } from "ai";

const readOnly = new Set(["github_get_issue", "github_search_issues"]);

export const toolApproval: ToolApprovalConfiguration<ToolSet, unknown> = ({
  toolCall,
}) =>
  toolCall.toolName.startsWith("github_") && !readOnly.has(toolCall.toolName)
    ? "user-approval"
    : "not-applicable";
```

Pass it to `streamText` as `toolApproval`, and set the client predicate from [human-in-loop.md](./human-in-loop.md). A tool with its own renderer, such as `IssueCard`, must then also draw the open request.

The names in one request must be unique. `aiToolkit.tools()` throws when two servers expose the same name, or when an MCP name matches a toolkit, provider or uploaded tool. A `prefix` per server avoids both.

For per-user tokens or feature flags, call `defineMcpToolkit` inside the handler, after your auth check, instead of at module scope.

## Connection lifetime

- **Per request**, as above: works everywhere, including serverless. Each request connects and lists tools again.
- **Shared**: create the `AISDKToolkit` at module scope and never close it. Connections are reused, which suits a long-lived Node server with the same credentials for everyone. A connection that drops later is not replaced: `tools()` keeps throwing `failed to list tools` until you call `close()`, so catch that error, close, and retry once.

## Without a toolkit

If the route builds its AI SDK tools by hand, install `@ai-sdk/mcp` and use `createMCPClient({ transport })` directly. Merge `await client.tools()` into the one tool set after `frontendTools(tools ?? {})`, and close the client in the same three callbacks. Nothing reports name collisions there: the later spread wins.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| `MCP toolkit entry "x" failed to connect` | Wrong URL, transport or credentials. The cause follows in the message |
| `MCP tool name collision` or `conflicts with toolkit tool` | Add a `prefix` |
| `stdio MCP transport requires a runtime that can spawn a subprocess` | The route runs on edge or a worker. Use an HTTP server |
| Your renderer does not appear | The key lacks the `prefix` |
| `result.title` is `undefined` | Read `result.structuredContent` or `result.content` |
| A failed call looks successful | MCP reports tool errors as `result.isError`; the `isError` prop stays false |

Tool descriptions and results from an MCP server are untrusted text that the model reads. Connect only servers you trust, and never build a `stdio` command from user input.
