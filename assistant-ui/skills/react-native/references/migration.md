# Port a web chat to native

The runtime, tools and server carry over. The UI is rebuilt from native elements or primitives. For moving an old assistant-ui version forward, use the [update](../../update/SKILL.md) skill first, then port.

## What carries over

| Part | On native |
| --- | --- |
| Chat route and streaming endpoints | Unchanged. Requests from a native app send no browser `Origin`, so a same-origin check does not protect the route: authenticate with a token. |
| `useChatRuntime`, `useLocalRuntime`, `useExternalStoreRuntime`, `useRemoteThreadListRuntime` | Same options. The `api` URL has to be reachable from a device. |
| Thread list, history, feedback and model adapters | Same code, with absolute URLs |
| `useAui`, `useAuiState`, `useAuiEvent`, `AuiIf`, `AuiConfig`, `Tools` | Same, imported from `@assistant-ui/react-native` |
| Tool schemas and `execute` | Same. `render` is rewritten with native components. |

## What changes

| Web | Native |
| --- | --- |
| `Thread`, `ThreadList` from the registry | The native items from `https://r.assistant-ui.com/native/`; see [elements](./elements.md) |
| `ThreadPrimitive.Viewport` with `Messages`, `ScrollToBottom`, `ViewportFooter` | `ThreadPrimitive.MessagesFlatList` between the header and the composer; it follows new content itself |
| `ComposerPrimitive.AddAttachment` opens a file dialog | You open a picker in `onPress`; see [adapters](./adapters.md#images) |
| `ActionBarPrimitive.Copy` | Needs `copyToClipboard` |
| `ActionBarPrimitive.Root hideWhenRunning autohide` | `AuiIf` around the buttons |
| `ThreadListPrimitive.Items` with children | `ThreadListPrimitive.Items renderItem` |
| `MarkdownTextPrimitive` | The kit's `MarkdownText` |
| `AssistantModal`, popovers, hover menus | A navigation modal or a bottom sheet of your own |
| Mentions, slash commands, dictation, selection toolbar | No native parts |
| Tailwind with `@theme inline` | Uniwind, with `--color-*` tokens declared directly; see [existing-app](./existing-app.md#theme-tokens) |
| `localStorage` persistence | `createLocalStorageAdapter` over AsyncStorage; see [adapters](./adapters.md#keep-chats-on-the-device) |
| Widget (HTML) generative UI | Spec mode only |

The full list of missing parts is in [primitives](./primitives.md#web-parts-without-a-native-counterpart).

## Order of work

1. Install `@assistant-ui/react-native` in the native app. Do not install `@assistant-ui/react` there.
2. Copy the runtime hook and replace the endpoint. This is the only change most hooks need:

   ```ts title="hooks/use-app-runtime.ts"
   import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
   import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";

   export function useAppRuntime(getToken: () => Promise<string>) {
     return useChatRuntime({
       transport: new AssistantChatTransport({
         api: `${process.env.EXPO_PUBLIC_API_URL}/api/chat`,
         headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
       }),
       sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
     });
   }
   ```

3. Replace cookies with a token. A native app has no browser session, so a route that reads a session cookie answers 401.
4. Change the imports of shared state components from `@assistant-ui/react` to `@assistant-ui/react-native`.
5. Install the native `thread` and `thread-list`, and move your slot components over one by one.
6. Rewrite tool renderers, then test on a device.

## Share code in a monorepo

Share what has no UI: the runtime hook, adapters, tool schemas and `execute` functions. `@assistant-ui/ai-sdk` has a native build, so a shared hook that imports only from it and from `ai` works in both apps. A module that imports `@assistant-ui/react` or `@assistant-ui/react-native` belongs to one platform.

A toolkit entry with `render` belongs to one platform too. Export the schemas and executors from the shared package and add each platform's `render`:

```tsx title="apps/native/toolkit.tsx"
import { defineToolkit } from "@assistant-ui/react-native";
import { searchOrders } from "@acme/shared/tools";
import { Text } from "react-native";

export const toolkit = defineToolkit({
  search_orders: {
    ...searchOrders,
    type: "frontend",
    render: ({ status }) => (
      <Text>{status.type === "running" ? "Searching" : "Done"}</Text>
    ),
  },
});
```
