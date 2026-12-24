# Native hooks

State, actions, events and model context work exactly as in `@assistant-ui/react`; only the import path changes. This file covers which hooks exist on native and the patterns a native screen needs. For the state tree itself, see [state-hooks](../../runtime/references/state-hooks.md).

## State, actions, events

| Hook | Returns | Rule |
| --- | --- | --- |
| `useAuiState(selector)` | The selected value | Return a primitive or a stable reference. A selector that builds an object or array fails with "Maximum update depth exceeded". |
| `useAui()` | The client | Use it in handlers. Takes no arguments. |
| `useAuiEvent(name, callback)` | Nothing | Runs on the event without re-rendering. |

A header and a drawer that follow the runtime:

```tsx title="components/chat-header.tsx"
import { useAui, useAuiEvent, useAuiState } from "@assistant-ui/react-native";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";

export function ChatHeader({ closeDrawer }: { closeDrawer: () => void }) {
  const aui = useAui();
  const title = useAuiState((s) => s.threadListItem.title || "New chat");
  const isRunning = useAuiState((s) => s.thread.isRunning);

  useAuiEvent("threads.selectionChanged", closeDrawer);
  useAuiEvent("thread.runEnd", () => {
    AccessibilityInfo.announceForAccessibility("Response finished");
  });

  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text numberOfLines={1}>{title}</Text>
      <Pressable
        accessibilityRole="button"
        disabled={isRunning}
        onPress={() => aui.threads.switchToNewThread()}
      >
        <Text>New</Text>
      </Pressable>
    </View>
  );
}
```

Common actions:

| Goal | Call |
| --- | --- |
| Send a prompt without touching the draft | `aui.thread.append("Summarize this")` |
| Fill or send the draft | `aui.composer.setText(text)`, `aui.composer.send()` |
| Stop the run | `aui.thread.cancelRun()` |
| Open a thread, for example from a push notification | `aui.threads.switchToThread(id)` |
| Inside a message row | `aui.message.reload()`, `aui.composer.beginEdit()` |

A scope exists only under the component that provides it: `s.message` in a message row, `s.part` in a part, `s.threadListItem` in a list row (elsewhere it is the selected thread). Read a scope that may be missing through `s.optional`, for example `s.optional.message?.role`.

## Runtime hooks

| Hook | From | Use it when |
| --- | --- | --- |
| `useChatRuntime` | `@assistant-ui/ai-sdk` | The backend returns an AI SDK UI message stream |
| `useLocalRuntime` | `@assistant-ui/react-native` | You write a `ChatModelAdapter` for another protocol |
| `useExternalStoreRuntime` | `@assistant-ui/react-native` | Your own store owns the messages |
| `useRemoteThreadListRuntime` | `@assistant-ui/react-native` | Threads are listed and stored by an adapter |

Create the runtime in one place, above the navigator. A runtime created inside a screen is destroyed with the screen, and its running response with it.

`useAssistantTransportRuntime` is not exported on native.

## Model context

`useAssistantInstructions(text)` and `useAssistantContext({ getContext })` add to the system prompt while the component is mounted:

```tsx title="components/order-context.tsx"
import {
  useAssistantContext,
  useAssistantInstructions,
} from "@assistant-ui/react-native";

export function OrderContext({ orderId }: { orderId: string }) {
  useAssistantInstructions("Answer questions about the open order.");
  useAssistantContext({ getContext: () => `Open order: ${orderId}` });
  return null;
}
```

Render it anywhere under the provider. Both arrive in the `system` field of the request, so they have no effect until the route passes `system` to the model as `instructions`. The chat route in the Expo scaffold reads only `messages` and `tools`; add `system` there.

Tools go through `Tools({ toolkit })` in the provider's `config`; see the main [SKILL](../SKILL.md#tools). `useAuiToolOverrides`, `Interactables` and `useAssistantDataUI` are exported on native too, and `render` functions return native components. `makeAssistantVisible`, the assistant frame hooks and the WebMCP provider are web only.
