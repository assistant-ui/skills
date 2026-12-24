# DevTools

`@assistant-ui/react-devtools` shows the live runtime state in the browser. Reach for it when a message, tool or instruction is not where you expect it, before adding `console.log` calls. It is for React on the web.

```bash
npm install @assistant-ui/react-devtools
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { DevToolsModal } from "@assistant-ui/react-devtools";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export function Assistant() {
  const runtime = useChatRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <Thread />
      </main>
      <DevToolsModal />
    </AssistantRuntimeProvider>
  );
}
```

A round button appears in the bottom corner. When `NODE_ENV` is `production` the component renders nothing and never loads the panel, so it can stay in the code. It inspects every `AssistantRuntimeProvider` on the page.

| Tab | Look here when |
| --- | --- |
| Thread | A message, part, status or attachment looks wrong |
| Context | The model ignores an instruction or a tool. This is what the runtime will send: `system`, tools and config |
| Activity | You need the order of events, for example whether a run started or a tool finished |
| Raw | You want a value's exact path for a `useAuiState` selector |

If a tool is listed under Context but the model never calls it, the problem is on the server; see the gotchas in [ai-sdk.md](./ai-sdk.md#gotchas).

## Your own tab

`plugins` adds tabs. Each receives the inspected instance in `data`: `state`, `logs`, `modelContext` and `scopes`.

```tsx title="components/chat-devtools.tsx"
import {
  createDevToolsPlugin,
  DevToolsModal,
} from "@assistant-ui/react-devtools";

const events = createDevToolsPlugin({
  id: "event-names",
  label: "Event names",
  Component: ({ data }) => (
    <pre>{data.logs.map((entry) => entry.event).join("\n")}</pre>
  ),
});

const plugins = [events];

export const ChatDevTools = () => <DevToolsModal plugins={plugins} />;
```

`DevToolsPanel` renders the same panel inline, for a page of its own. Wrap it in `ShadowRoot` so its styles load and stay separate from the app's.
