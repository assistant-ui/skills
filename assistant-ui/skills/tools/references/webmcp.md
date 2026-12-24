# WebMCP

WebMCP lets a page publish tools to the agent that the user runs in their browser. The page calls `registerTool` on `document.modelContext`, and the browser's agent can call the tool. Your page is the tool server here, not an MCP client.

`unstable_useWebMcpProvider` publishes the frontend tools you already registered with `Tools({ toolkit })`, so one definition serves your chat and the browser agent. The hook and WebMCP itself are experimental and can change in any release.

## Browser support

Chrome provides `document.modelContext` behind the flag `chrome://flags/#enable-webmcp-testing`, for every origin including `localhost`. The origin trial covers Chrome 149 to 156 only, so from Chrome 157 a deployed site cannot turn the API on for its visitors. Without the flag the hook reports `"unsupported"`, unless an extension provides the API. Treat WebMCP as an extra, never as the only way to use a feature.

## Publish tools

Mount the hook once, below the provider that registers the toolkit:

```tsx title="app/web-mcp-tools.tsx"
"use client";

import {
  unstable_defaultWebMcpFilter,
  unstable_useWebMcpProvider,
} from "@assistant-ui/react";

const PUBLIC_TOOLS = new Set(["search_docs", "get_order_status"]);

export function WebMcpTools() {
  const { status, registeredToolNames } = unstable_useWebMcpProvider({
    filter: (name, tool) =>
      unstable_defaultWebMcpFilter(name, tool) && PUBLIC_TOOLS.has(name),
  });

  if (status === "unsupported") return null;
  return <p>Shared with your browser: {registeredToolNames.join(", ")}</p>;
}
```

`status` is `"active"` or `"unsupported"`. It is decided when the hook mounts, so reload the page after enabling the flag. `registeredToolNames` is sorted and leaves out names that the browser refused.

## Choose what to publish

Without a `filter`, every enabled frontend tool with an `execute` is published. That includes the tools of servers that users connect through [react-mcp](../../react-mcp/SKILL.md). Backend, human, provider and disabled tools are not.

Your `filter` replaces the default test. A filter that only checks names would also publish a backend tool of that name, so keep `unstable_defaultWebMcpFilter` in the expression as above.

Use an allow list. A published tool can be called by anyone who drives that browser, without your system prompt and without an approval step. Publish only what you would expose as an open API for the current session, and leave destructive tools out.

## How a call behaves

- Arguments are validated against a Standard Schema such as Zod first, and invalid ones return an error to the agent. A plain JSON Schema is not checked, so validate in `execute`.
- `execute` gets a `toolCallId` and an `abortSignal`. The signal also fires when the tool is unregistered.
- `toModelOutput` shapes the answer when it exists. Otherwise, and also when it throws, the result itself is sent as text, so do not return anything the agent must not see.
- `human()` always rejects, because no renderer is involved. A tool that asks for confirmation that way fails for the browser agent.
- Nothing appears in the thread. The call does not pass through your chat.

## Registration

The hook follows the toolkit. A tool that leaves is unregistered, and a changed description or schema registers again. A new `execute` alone does not register again, because the live registration calls the latest one.

If the browser refuses a name, the hook warns once in the console and does not retry while the tool stays registered. Remount the component to try again.

| Console warning contains | Cause |
| --- | --- |
| `was not permitted` | The page's tools permission is off, for example in a cross-origin iframe without `allow="tools"` |
| `name may already be registered` | Another script on the page owns the name. Rename the tool |
| `filter or schema conversion failed` | Your `filter` threw, or `parameters` cannot become JSON Schema |

Browser agents and background: [WebMCP docs](https://www.assistant-ui.com/docs/tools/webmcp).
