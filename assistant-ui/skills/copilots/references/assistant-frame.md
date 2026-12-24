# Assistant Frame

An app inside an iframe can offer tools and instructions to the assistant in the parent window. The tools run in the iframe, with its origin and session. The parent receives only their schemas and results, over `postMessage`.

Use it for a plugin or an embedded product that you or a partner controls. For widgets that an MCP server ships, use MCP Apps in [tools](../../tools/references/mcp-apps.md). For HTML that a model wrote, use the sandboxed frame in [generative-ui](../../generative-ui/references/generative-frame.md).

## In the iframe

Collect tools in a `ModelContextRegistry` and publish it to the parent's exact origin:

```ts title="embed/assistant.ts"
import {
  AssistantFrameProvider,
  ModelContextRegistry,
} from "@assistant-ui/react";
import { z } from "zod";

const registry = new ModelContextRegistry();

registry.addTool({
  toolName: "catalog_search",
  description: "Searches the partner catalog.",
  parameters: z.object({ query: z.string() }),
  execute: async ({ query }: { query: string }) => {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    return response.json();
  },
});

registry.addInstruction("Use catalog_search for partner products.");

export const stopSharing = AssistantFrameProvider.addModelContextProvider(
  registry,
  "https://app.example.com",
);
```

Import the file once in the embedded page. No runtime or provider component is needed there. Later changes to the registry reach the parent on their own, and `stopSharing()` withdraws everything.

## In the parent

```tsx title="components/partner-frame.tsx"
"use client";

import { useCallback, useRef } from "react";
import {
  useAssistantFrameHost,
  useAui,
  type AssistantFrameHost,
} from "@assistant-ui/react";

export function PartnerFrame() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const aui = useAui();
  const register = useCallback(
    (host: AssistantFrameHost) => aui.modelContext.register(host),
    [aui],
  );

  useAssistantFrameHost({
    iframeRef,
    targetOrigin: "https://embed.partner.com",
    register,
  });

  return (
    <iframe
      ref={iframeRef}
      src="https://embed.partner.com/assistant"
      title="Partner catalog"
      sandbox="allow-scripts allow-same-origin allow-forms"
    />
  );
}
```

`register` is required and has to be stable, because a new function reconnects the frame. The tools then behave like other browser tools: the route forwards `system` and `tools`, and the runtime needs `sendAutomaticallyWhen`, as in [SKILL.md](../SKILL.md).

## Origins and trust

- Both sides check the sender's origin and window. `targetOrigin` defaults to the page's own origin on each side, so a cross-origin embed must name the other one exactly, on both sides.
- `"*"` accepts any origin. Do not use it for a frame that has tools or private instructions.
- A frame has one origin policy. Publishing to two different explicit origins throws.
- The frame's instructions join your system prompt, and its tool results go to the model. Connect only frames you trust with that, and keep approvals and authorization for your own tools in place.
- A sandboxed frame without `allow-same-origin` has the origin `null` and never matches. Add that flag only for a frame on a different origin than your app.

## Limits

- A call fails after 30 seconds, and when the frame navigates or is removed.
- Arguments are checked in the iframe against the tool's schema. Results have to survive `postMessage`, so return plain data.
- Only the name, description, parameters, type, and disabled flag cross over. `human()` is not supported in a frame, and `toModelOutput` and streaming executors are not used. Calls show as `ToolFallback` in the parent.
- A name the parent already uses stays with the parent. If two frames publish the same name, neither tool is registered. Both cases log a warning, so prefix names per partner.
- Outside React, use `new AssistantFrameHost(iframe.contentWindow, origin)` as a model context provider. Call its `frameLoaded()` on every `load` event of the iframe, and `dispose()` at the end.
