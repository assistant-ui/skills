# Native elements

The kit is the web elements catalog rebuilt for React Native: source files you own, styled with [Uniwind](https://uniwind.dev) classes on `View`, `Text` and `Pressable`. DOM elements from the web registry never render in a native app.

## Contents

- [Install](#install)
- [What ships](#what-ships)
- [Thread slots](#thread-slots)
- [Tool UI](#tool-ui)
- [Approvals](#approvals)
- [Delegated tasks](#delegated-tasks)
- [Generative UI](#generative-ui)
- [Editing the files](#editing-the-files)
- [Web export](#web-export)

## Install

```bash
npx shadcn@latest add https://r.assistant-ui.com/native/thread.json https://r.assistant-ui.com/native/thread-list.json --yes
npx expo install --fix
```

Use the full URL with `/native/`: a bare `@assistant-ui/thread` resolves to the web version unless `components.json` maps the namespace to the native tree. To write short names, add `"registries": { "@assistant-ui": "https://r.assistant-ui.com/native/{name}.json" }` there. `expo install --fix` aligns the Expo modules the files import with your SDK. The app needs Uniwind in Metro, a `global.css` with the color tokens, a `components.json` and the `@/` path alias first; [existing-app](./existing-app.md) has all four.

Files land in `components/assistant-ui/elements/` and `utils/`, `components/ui/icon.tsx` and `lib/utils.ts`. Installing an item again with `--overwrite` replaces your edits.

## What ships

`.aui` files read the runtime. The others take plain props and work anywhere, also without a runtime.

| Item name | File and export | Purpose |
| --- | --- | --- |
| `thread` | `thread.aui`: `Thread`, `useThreadViewport` | Messages, composer, suggestions, edit, branches, copy and reload. Brings `attachment`, `file`, `image`, `reasoning`, `markdown-text`, `elements-typing-indicator` and `elements-tool-fallback`. |
| `thread-list` | `thread-list.aui`: `ThreadList` | New chat row and the list of threads. No archive, delete or search controls. |
| `attachment` | `attachment.aui`: `ComposerAddAttachment`, `ComposerAttachments`, `UserMessageAttachments` | Image picker button and previews. |
| `markdown-text` | `markdown-text`: `MarkdownText` | Streaming Markdown with code blocks. |
| `reasoning` | `reasoning.aui`: `Reasoning`, `ReasoningRoot` and parts | Collapsible reasoning. |
| `conversation-map` | `conversation-map.aui`: `ConversationMapAui` | One tick per turn, for the `Rail` slot. |
| `task-card` | `task-card.aui`: `TaskCard`, `TaskGroup` | Delegated tasks, for the `TaskGroup` slot. |
| `agent-status` | `agent-status.aui`: `AgentStatus`, `TaskTray` | Summary pill and bottom sheet over `s.thread.tasks`. |
| `voice-conversation` | `voice-conversation.aui`: `VoiceConversation` | Call screen bound to the thread's voice session. |
| `elements-approval-card` | `approval-card`: `ApprovalCard` | Allow or deny a command. |
| `elements-tool-timeline` | `tool-timeline`: `ToolTimeline` | A run of steps with file stats. |
| `elements-agent-status`, `elements-task-card`, `elements-voice-conversation`, `elements-conversation-map`, `elements-reasoning` | The same names without `.aui` | Props-only versions. |
| `elements-message-queue`, `elements-error-state`, `elements-stopped-run`, `elements-typing-indicator`, `elements-icon-button` | `MessageQueue`, `ErrorState`, `StoppedRun`, `TypingIndicator`, `IconButton` | Small props-only pieces. |
| `file`, `image` | `file`: `File`; `image`: `Image` | File and image message parts. |

There is no native tool group, sources, follow-up suggestions, model picker, mention popover or assistant modal. Build those from [primitives](./primitives.md).

## Thread slots

`Thread` takes `components` and `history`. Define `components` at module scope: mounting or removing the `Rail` slot remounts the message list.

| Slot | Replaces |
| --- | --- |
| `Welcome` | The empty state above the composer |
| `AssistantMessage` | The whole assistant message, including tool rendering |
| `Indicator` | The dots shown while the assistant works |
| `ToolFallback` | Tool calls without a registered renderer |
| `TaskGroup` | Tool calls that carry a nested conversation |
| `ComposerInput` | The text input of the new-message composer and the edit composer |
| `Rail` | Overlay in the left gutter; reads the list through `useThreadViewport()` |

`ComposerInput` mounts in both composers, so read `s.composer.type` to tell them apart. Use `ComposerPrimitive.Input` to keep the binding, or drive your own editor through `useAui()`:

```tsx title="app/index.tsx"
import { useAui, useAuiState } from "@assistant-ui/react-native";
import { TextInput } from "react-native";
import { ConversationMapAui } from "@/components/assistant-ui/elements/conversation-map.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

function ComposerInput() {
  const aui = useAui();
  const text = useAuiState((s) => s.composer.text);
  const isEdit = useAuiState((s) => s.composer.type === "edit");

  return (
    <TextInput
      value={text}
      onChangeText={(next) => aui.composer.setText(next)}
      placeholder={isEdit ? undefined : "Ask the agent"}
      accessibilityLabel="Message input"
      autoFocus={isEdit}
      multiline
      style={{ minHeight: 40, maxHeight: 192, fontSize: 16 }}
    />
  );
}

const components = { ComposerInput, Rail: ConversationMapAui };

export default function ChatScreen() {
  return <Thread components={components} />;
}
```

`history` pages older messages in; see [custom-backend](./custom-backend.md#page-a-long-history).

`Thread` measures its position for `KeyboardAvoidingView` and reads safe area insets, so give it a parent with a real height and a `SafeAreaProvider` above it. Expo Router already mounts one.

## Tool UI

Register one renderer per tool with a toolkit. A `type: "backend"` entry with only `render` draws a tool the server defines and runs:

```tsx title="app/chat-provider.tsx"
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
  defineToolkit,
  type AssistantRuntime,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

const RunCommand: ToolCallMessagePartComponent<{ command: string }> = ({
  args,
  status,
}) => (
  <View style={{ padding: 12 }}>
    <Text>
      {status.type === "running" ? "Running" : "Finished"} {args.command}
    </Text>
  </View>
);

const toolkit = defineToolkit({
  run_command: { type: "backend", render: RunCommand },
});

export function ChatProvider({
  runtime,
  children,
}: {
  runtime: AssistantRuntime;
  children: ReactNode;
}) {
  const config = AuiConfig({ tools: Tools({ toolkit }) });
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

Arguments stream in, so a field can be missing while `status.type` is `"running"`. Text on native must sit inside `Text`: a renderer that returns a bare string under a `View` crashes. In a `"use generative"` file, write `execute: externalTool()` instead of `type`.

## Approvals

The installed `ToolFallback` already renders the controls for approval gates, interrupts and approval questions, and a receipt after the answer. Two ways to change it:

- One tool: a toolkit renderer that shows `ApprovalCard` while the request is open.
- Every unregistered tool: a `ToolFallback` slot. A replacement takes over the approval job for every call it renders, so render `ToolFallbackApproval` from `tool-fallback` inside it.

```tsx title="components/run-command-approval.tsx"
import type { ToolCallMessagePartComponent } from "@assistant-ui/react-native";
import { ApprovalCard } from "@/components/assistant-ui/elements/approval-card";

export const RunCommandApproval: ToolCallMessagePartComponent<{
  command: string;
}> = ({ toolName, args, approval, respondToApproval }) => {
  if (
    !approval ||
    approval.approved !== undefined ||
    approval.resolution !== undefined
  )
    return null;

  const answer = (approved: boolean) => {
    respondToApproval({ approved }).catch(() => {});
  };

  return (
    <ApprovalCard
      state="request"
      title={`Run ${toolName}`}
      subtitle="Needs your approval"
      command={args.command}
      onAllowOnce={() => answer(true)}
      onDeny={() => answer(false)}
    />
  );
};
```

When `approval.options` is present, offer only those options and answer with `{ optionId }`. The server side of approvals, and the `sendAutomaticallyWhen` predicate that posts the answer back, are in [human in the loop](../../tools/references/human-in-loop.md).

## Delegated tasks

A tool call that carries nested `messages` renders like any other call until you pass the `TaskGroup` slot:

```tsx title="app/tasks.tsx"
import { View } from "react-native";
import { TaskTray } from "@/components/assistant-ui/elements/agent-status.aui";
import { TaskGroup } from "@/components/assistant-ui/elements/task-card.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const components = { TaskGroup };

export default function TasksScreen() {
  return (
    <View style={{ flex: 1 }}>
      <TaskTray />
      <Thread components={components} />
    </View>
  );
}
```

The group shows four lanes and reveals more on request. `AgentStatus` and `TaskTray` read `s.thread.tasks`, so they sit anywhere under the provider.

## Generative UI

```bash
npx expo install @assistant-ui/generative-ui generative-frame zod
```

```tsx title="components/spec-tools.tsx"
import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { Tools, useAssistantInstructions } from "@assistant-ui/react-native";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui";

const { catalog, components } = toSpecCatalog();
const spec = createSpecToolkit(catalog, { components });

export const specTools = Tools({
  toolkit: spec.entries({ execution: "frontend", display: "standalone" }),
});

const guidance = (spec.modules ?? [])
  .map((module) => module.guidance())
  .join("\n\n");

export function SpecInstructions() {
  useAssistantInstructions(guidance);
  return null;
}
```

Use `specTools` as the `tools` scope of `AuiConfig` and render `<SpecInstructions />` inside the provider. To combine it with your own tools, spread `spec.entries(...)` into your toolkit, because one `AuiConfig` has one `tools` scope. The route has to forward both `tools` and `system`, as the one in the main [SKILL](../SKILL.md#wire-it-by-hand) does. A few components change shape on a phone (`Chart` draws bars, `Diagram` shows its source, `DatePicker` is a text field); see the [native generative UI page](https://www.assistant-ui.com/docs/react-native/generative-ui).

## Editing the files

- **Touch targets.** Small controls reach 48dp through `hitSlop`. Reuse `iconButtonHitSlop` and `groupedIconButtonHitSlop` from `icon-button`, and `textButtonHitSlop` from `surfaces`. Hit slop never extends past the parent view.
- **Announcements.** `accessibilityLiveRegion` does nothing on iOS. Use `useAnnounce(message)` from `surfaces`.
- **Motion.** `useMotion()` is false while the OS reduce-motion setting is on. Start looping animations with `isInteraction: false`, or they block the list from rendering rows.
- **Icons.** `<Icon as={XIcon} className="size-4 text-foreground" />` maps only size and color. Put margins and other layout classes on a wrapping `View`.
- **Parts the thread skips.** The native `Thread` renders nothing for `source` parts. Add a `case "source"` to the switch in `thread.aui.tsx` when your model cites sources.
- **Classes.** `active:` and `dark:` work as on the web; prefix web-only classes with `web:`.

## Web export

The same files run under react-native-web. A static export renders without CSS variables, so a value read with `useCSSVariable`, `useUniwind().theme` or a class-to-prop mapping must wait for `useHydrated()` from `surfaces`, as the kit does. react-native-web has no `maintainVisibleContentPosition`, so a list can jump when older messages load. See [web export](https://www.assistant-ui.com/docs/react-native/web-export).
