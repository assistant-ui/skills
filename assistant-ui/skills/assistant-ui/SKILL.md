---
name: assistant-ui
description: "Overview and router for assistant-ui, the open source library for AI chat interfaces in React, Vue, Solid, Svelte, React Native, and the terminal. Use for a first request such as adding an AI chat to an app, for questions about how components, runtime, and backend fit together, for choosing packages or a runtime, and when no sibling skill clearly fits. For a known task go straight to the sibling: setup to install or connect a backend, elements for the styled components, tools for tool calls, cloud for saved threads, update for upgrades."
license: MIT
---

# assistant-ui

assistant-ui gives an app a chat interface: components draw the conversation, a runtime holds it and talks to the backend, and Assistant Cloud can store it. Your backend calls the model.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Start here

1. **Look at the project.** Vue, Solid, Svelte, React Native and Ink each have a skill of their own, listed [below](#where-to-go-next); go there now. Otherwise, does `package.json` list `@assistant-ui/react`? If yes, note its version and work with what exists. A version below 0.16 with old APIs in the code means [update](../update/SKILL.md) comes first.
2. **No install yet:** run the guided setup. It works in an empty folder and in an existing app, and installs the styled components.

   ```bash
   npx assistant-ui@latest setup
   ```

   Run it in the background and read its output, because it stays open for the whole install. Add `--unattended` when nobody will answer its questions. Details and the manual path are in [setup](../setup/SKILL.md).
3. **Use the styled elements** (`Thread`, `ThreadList`, `AssistantModal`) unless the user asked for a custom design. They are source files in the project, so restyling them is normal editing. Build from primitives only for a layout the elements cannot give.

## The smallest complete app

```tsx title="app/page.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export default function Page() {
  const runtime = useChatRuntime();
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="h-dvh">
        <Thread />
      </div>
    </AssistantRuntimeProvider>
  );
}
```

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from "ai";

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = frontendTools(tools ?? {});

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

`Thread` fills its parent, so the parent needs a height. `useChatRuntime()` posts to `/api/chat`. The model key stays on the server, and anyone who can call the route spends it, so authenticate the route before you deploy.

## Pick the runtime by backend

| Backend | Runtime |
| --- | --- |
| Vercel AI SDK, or no backend yet | `useChatRuntime` from `@assistant-ui/ai-sdk` |
| Mastra, Cloudflare Agents, OpenAI Agents SDK | The AI SDK runtime, with a guide for each in [setup](../setup/SKILL.md) |
| LangGraph or LangChain | `useStreamRuntime` or `useLangGraphRuntime`; [setup](../setup/SKILL.md) says which |
| Google ADK, A2A, AG-UI, Eve, Flue, OpenCode, Pi | The adapter package of the same name |
| Pydantic AI and other AG-UI servers | `useAgUiRuntime` |
| Your own API, and assistant-ui may keep the messages | `useLocalRuntime` |
| Messages already in Redux, Zustand, or another store | `useExternalStoreRuntime` |
| Your own server that streams agent state | `useAssistantTransportRuntime` |

Changing the runtime later does not change the components, so start with the one that fits today.

## Rules that hold everywhere

- **Everything that reads chat state sits under `AssistantRuntimeProvider`.** Tools, suggestions and other scopes go in its `config` prop, built with `AuiConfig({ ... })`.
- **Read with `useAuiState`, act through `useAui`.** The selector returns one primitive or stable reference, never a new object or array.

  ```tsx
  import { useAui, useAuiState } from "@assistant-ui/react";

  export function StopButton() {
    const aui = useAui();
    const isRunning = useAuiState((s) => s.thread.isRunning);
    if (!isRunning) return null;
    return <button onClick={() => aui.thread.cancelRun()}>Stop</button>;
  }
  ```

- **Scopes are properties, methods are calls:** `aui.thread.cancelRun()`, `aui.threads.switchToNewThread()`.
- **Never put a provider key or a Cloud API key in client code.** The browser talks to your route or to Assistant Cloud with a user token.
- **`unstable_` means the API can change in any release.** Editors strike it through with "Experimental since". Pin the version and keep it behind one wrapper of your own; it is not on its way out.
- **Import the AI SDK adapter from `@assistant-ui/ai-sdk`.** `@assistant-ui/react-ai-sdk` only re-exports it.

## Where to go next

| Task | Skill |
| --- | --- |
| Install, scaffold, connect a backend | [setup](../setup/SKILL.md) |
| Add or restyle ready-made components | [elements](../elements/SKILL.md) |
| Build a custom chat layout, composer, message, mentions, slash commands | [primitives](../primitives/SKILL.md) |
| Read or change chat state, events, attachments, speech, voice, custom runtimes | [runtime](../runtime/SKILL.md) |
| Let the model call functions, show tool calls, ask for approval, use MCP | [tools](../tools/SKILL.md) |
| Let the model compose the interface, or post it to Slack and Teams | [generative-ui](../generative-ui/SKILL.md) |
| Let the assistant see and edit the app around it | [copilots](../copilots/SKILL.md) |
| Several conversations, a sidebar | [thread-list](../thread-list/SKILL.md) |
| Save threads, sign users in, run reports, scores | [cloud](../cloud/SKILL.md) |
| Markdown, code highlighting, math, diagrams | [markdown](../markdown/SKILL.md) |
| A custom streaming backend, resuming a reply after a reload, Python | [streaming](../streaming/SKILL.md) |
| Users connect their own MCP servers | [react-mcp](../react-mcp/SKILL.md) |
| Trace model calls | [observability](../observability/SKILL.md) |
| Remember the user across conversations | [memory](../memory/SKILL.md) |
| Vue or Nuxt | [vue](../vue/SKILL.md) |
| Solid | [solid](../solid/SKILL.md) |
| Svelte or SvelteKit | [svelte](../svelte/SKILL.md) |
| iOS, Android, Expo | [react-native](../react-native/SKILL.md) |
| Terminal | [ink](../ink/SKILL.md) |
| Move from an older version | [update](../update/SKILL.md) |

The code in this table's skills is for React on the web unless the skill says otherwise. Vue, Solid, Svelte, React Native and Ink have their own packages with similar names, so open their skill before you write code for them.

## References

- [architecture](./references/architecture.md): what each layer owns, how a turn runs, scopes, and the message model. Read it before you design something that crosses layers.
- [packages](./references/packages.md): every published package and when to install it.
- [Working examples](../setup/references/examples.md): a complete app for most backends, features and platforms.
