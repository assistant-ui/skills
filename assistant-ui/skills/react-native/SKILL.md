---
name: react-native
description: "Builds assistant-ui chat for iOS and Android with `@assistant-ui/react-native`: the Expo scaffold, the Uniwind-styled element kit, native primitives such as `ThreadPrimitive.MessagesFlatList`, `@assistant-ui/metro` toolkits, attachments and thread lists. Use for any Expo or bare React Native chat screen, when a chat request fails on a device (404 on `/api/chat`, localhost, \"The response body is empty\"), or when porting a web chat to native. For browser apps use `setup` and `elements`; for terminals use `ink`."
license: MIT
---

# React Native

`@assistant-ui/react-native` runs the same runtime as the web package and renders it with native primitives. A styled element kit (`Thread`, `ThreadList`, approval card and more) installs as source files, and `@assistant-ui/ai-sdk` connects the app to an AI SDK route.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick a starting point

| Situation | Path |
| --- | --- |
| New app | The scaffold below |
| Existing Expo or bare app | [existing-app](./references/existing-app.md), then the endpoint section below |
| Your own visual design, or no Tailwind | [primitives](./references/primitives.md) with `StyleSheet` |
| A web assistant-ui app that needs a native client | [migration](./references/migration.md) |

Install `@assistant-ui/react-native` only, never next to `@assistant-ui/react` in one app. The web package brings DOM code into the bundle, and a second copy of the shared core breaks `useAui`. Runtime hooks, tools, model context and external store APIs all come from the native package.

## New app

```bash
npx assistant-ui@latest create my-chat-app --native --force
cd my-chat-app
```

Without `--force`, `create` stops with exit code 2 when a coding agent runs it; [setup](../setup/SKILL.md) explains when to pass it.

The result is an Expo Router app with the kit installed, a drawer with the thread list, a sample toolkit, and a chat route at `app/api/chat+api.ts`. Decide where the model route runs before the first start:

- **In the app project.** Set `OPENAI_API_KEY` in `.env`. The route answers during development, on devices too; a release build needs it deployed somewhere.
- **On a separate server.** Set `EXPO_PUBLIC_CHAT_ENDPOINT_URL` in `.env` to the full URL of the route.

Then run `npx expo start`.

## The chat endpoint

A native app has no page origin, so what the request resolves against depends on where the route lives.

| Route | `api` value | Reachable from |
| --- | --- | --- |
| Expo API route in the same project | `/api/chat` | In development Expo resolves a leading slash against the dev server that served the bundle, also on a physical device. A release build uses the `origin` option of the `expo-router` plugin, so set it to the deployed server. |
| Separate server, iOS simulator | `http://localhost:3000/api/chat` | The simulator shares the computer's network. |
| Separate server, Android emulator | `http://10.0.2.2:3000/api/chat` | `localhost` is the emulator itself. |
| Separate server, physical device | `http://192.168.1.20:3000/api/chat` (the computer's LAN address) | The server has to listen on that interface, for example `0.0.0.0`. |
| Production | `https://...` | iOS and Android block plain HTTP by default in release builds. |

`EXPO_PUBLIC_*` variables are compiled into the bundle: restart Expo after changing one, and never put a key in one.

## Wire it by hand

The route is the same handler a web app uses: `app/api/chat+api.ts` as an Expo API route, or `app/api/chat/route.ts` in a Next.js backend. Add authentication before you ship, because anyone can call it.

```ts title="app/api/chat+api.ts"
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
  const aiSDKTools = frontendTools(tools ?? {});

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

```tsx title="hooks/use-app-runtime.ts"
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";

const CHAT_API = process.env.EXPO_PUBLIC_CHAT_ENDPOINT_URL || "/api/chat";

export function useAppRuntime() {
  return useChatRuntime({
    transport: new AssistantChatTransport({ api: CHAT_API }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
}
```

Mount the provider once, above the navigator, so the thread list and the thread share one selection:

```tsx title="app/_layout.tsx"
import "../global.css";
import { AssistantRuntimeProvider } from "@assistant-ui/react-native";
import { Stack } from "expo-router";
import { useAppRuntime } from "@/hooks/use-app-runtime";

export default function RootLayout() {
  const runtime = useAppRuntime();
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Stack />
    </AssistantRuntimeProvider>
  );
}
```

```tsx title="app/index.tsx"
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export default function ChatScreen() {
  return <Thread />;
}
```

`Thread` comes from the native registry (`npx shadcn@latest add https://r.assistant-ui.com/native/thread.json`), which needs Uniwind and a `components.json`: [existing-app](./references/existing-app.md) has both files.

## Tools

A toolkit is written as on the web, with native components in `render`. Metro compiles the `"use generative"` directive through `@assistant-ui/metro`; `withUniwindConfig` stays outermost.

```js title="metro.config.js"
const { getDefaultConfig } = require("expo/metro-config");
const { withAui } = require("@assistant-ui/metro");
const { withUniwindConfig } = require("uniwind/metro");

module.exports = withUniwindConfig(
  withAui({ ...getDefaultConfig(__dirname), aui: { backendless: true } }),
  { cssEntryFile: "./global.css", dtsFile: "./uniwind-types.d.ts" },
);
```

```tsx title="components/tools.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react-native";
import { Text } from "react-native";
import { z } from "zod";

export default defineToolkit({
  get_time_zone: {
    description: "Get the user's time zone",
    parameters: z.object({}),
    execute: async () => {
      "use client";
      return { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    },
    render: ({ result }) => <Text>{result?.timeZone ?? "Checking"}</Text>,
  },
});
```

Pass it to the provider as `config={AuiConfig({ tools: Tools({ toolkit }) })}`, both from `@assistant-ui/react-native`.

`backendless: true` makes the app upload the tool schemas with each request, which is what `frontendTools(tools)` in the route reads. Leave it out only when a server build imports the same toolkit file. The native build of `@assistant-ui/ai-sdk` does not export `AISDKToolkit` or `generativeTools`, so an Expo API route uses `frontendTools`. [Tools](../tools/SKILL.md) covers tool kinds and approvals; [elements](./references/elements.md) covers the tool UI and approval slots of the native thread.

## Generative UI

Native supports spec mode only: the model calls `render_spec` and native components draw the result. `createWidgetToolkit` and frame mode need a browser. The setup is in [elements](./references/elements.md#generative-ui).

## Gotchas

- **`The response body is empty` after sending.** React Native's own `fetch` has no streaming body. Expo SDK 56 and later replaces it with a streaming one; on an older SDK pass `fetch` from `expo/fetch` to the transport, with an absolute URL. See [custom-backend](./references/custom-backend.md).
- **The chat stops after a tool ran on the device.** The result goes back only when `sendAutomaticallyWhen` returns true, and its default is never.
- **Instructions have no effect.** `useAssistantInstructions` arrives in the `system` field of the request. The route in the scaffold does not read it; the route above does.
- **The model never calls a device tool.** The app was compiled without `aui: { backendless: true }`, or the route ignores the uploaded `tools`.
- **`className` does nothing.** Metro is not going through `withUniwindConfig`, or the file is outside the folder Tailwind scans.
- **The copy button stays disabled.** `ActionBarPrimitive.Copy` has no clipboard on native until you pass `copyToClipboard`.
- **Markdown shows as asterisks.** `MessagePrimitive.Content` and `Parts` render text with a plain `Text`. Use the kit's `MarkdownText` or a native Markdown renderer.

## References

- [elements](./references/elements.md): what the kit ships, item names, `Thread` slots, tool UI and approvals, tasks, generative UI.
- [primitives](./references/primitives.md): build your own thread, composer, message and thread list; what has no native counterpart.
- [hooks](./references/hooks.md): read state, call actions, listen to events, and the runtime and model context hooks native exports.
- [adapters](./references/adapters.md): attachments and documents, message history, feedback, speech, Assistant Cloud.
- [custom-backend](./references/custom-backend.md): your own streaming protocol, server-owned threads, paging long histories.
- [existing-app](./references/existing-app.md): Uniwind, theme tokens and the kit in an Expo or bare app you already have.
- [testing](./references/testing.md): Vitest setup and mocks for the copied elements.
- [migration](./references/migration.md): port a web assistant-ui chat to native.

## Related skills

- [runtime](../runtime/SKILL.md): runtime concepts, which are identical on native.
- [tools](../tools/SKILL.md): toolkits, human tools, approvals and MCP.
- [thread-list](../thread-list/SKILL.md): remote thread list adapters in depth.
- [generative-ui](../generative-ui/SKILL.md): spec vocabulary, actions and custom components.
