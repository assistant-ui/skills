# assistant-ui releases, newest first

Apply every section that is newer than the installed version, starting with the oldest of them. Run `npx assistant-ui@latest upgrade` first; the notes say what it leaves for you.

## Contents

- [0.16](#016)
- [Deprecated in 0.16](#deprecated-in-016)
- [0.15](#015)
- [0.14](#014)
- [0.13](#013)
- [0.12](#012)
- [0.11 and earlier](#011-and-earlier)
- [Copied elements](#copied-elements)
- [LangGraph](#langgraph)
- [Assistant Cloud](#assistant-cloud)
- [React 18](#react-18)

## 0.16

Five type names in `@assistant-ui/react` changed meaning. They now describe **store selections**, the values you get from `useAuiState` and the `aui` client. Snapshots taken from a **runtime object** have their own names. Nothing was removed, and there is no codemod.

| Value comes from `useAuiState` or `aui` | Value comes from `runtime...getState()` |
| --- | --- |
| `ThreadState` | `ThreadRuntimeState` |
| `MessageState` | `MessageRuntimeState` |
| `ComposerState` | `ComposerRuntimeState` |
| `AttachmentState` | `AttachmentRuntimeState` |
| `ThreadListItemState` | `ThreadListItemRuntimeState` |

Both clients and runtimes have a `getState()`, so look at the object it is called on:

```ts
import type {
  AssistantClient,
  AssistantRuntime,
  ThreadRuntimeState,
  ThreadState,
} from "@assistant-ui/react";

export function read(aui: AssistantClient, runtime: AssistantRuntime) {
  const selection: ThreadState = aui.thread.getState();
  const snapshot: ThreadRuntimeState = runtime.thread.getState();
  return { selection, snapshot };
}
```

How to apply it:

1. Search for the five names imported from `@assistant-ui/react`, including aliases, generics, and local re-exports.
2. Trace each annotated value to its source. Rename only the ones that hold a runtime snapshot.
3. Leave the short name on `useAuiState` selections, on `ThreadsState.main`, and on message render props. Code that relies on inference needs no change.
4. Never rename across the whole project. TypeScript accepts a runtime snapshot as a store value when it has every required field, and a second run would break correct code.

The `RuntimeState` names exist since 0.15.22, so you can rename before you upgrade. In `@assistant-ui/core`, import store types from `@assistant-ui/core/store`; its root still exports the deprecated runtime aliases.

## Deprecated in 0.16

These still work. Replace them when you touch the file.

| Deprecated | Use |
| --- | --- |
| `runtime.thread.getState().threadId` | `runtime.threads.mainItem.getState().id` |
| `runtime.thread.getState().metadata` | `runtime.threads.mainItem.getState()`, or `runtime.threads.getItemById(id).getState()` for another thread |
| `s.message.runState` to follow the latest reply | `s.thread.runState` |
| `ActionBarPrimitive.Resume` | `ThreadPrimitive.Resume` |
| `threadListItem.switchedTo`, `threadListItem.switchedAway` | `threads.selectionChanged`, see [0.15](#015) |
| `detach()` on a thread list item | `unmount()` |
| `useAui({ ... })`, `<AuiProvider value={...}>` | `AuiConfig` with `config` and `extends`, see [0.15](#015) |
| `ThreadPrimitive.If`, `ThreadPrimitive.Empty`, `MessagePrimitive.If`, `ComposerPrimitive.If` | `AuiIf` with a `condition` |
| `components` on `ThreadPrimitive.Messages`, `MessagePrimitive.Parts` and other iterators | A children render function, see [0.14](#014) |
| `ToolGroup`, `ReasoningGroup` and `ChainOfThought` in `components` | `MessagePrimitive.GroupedParts` |
| `useMessagePartText`, `useMessagePartReasoning` and the other part hooks | `useAuiState` on `s.part`, narrowed by `type` |
| `Unstable_AudioMessagePart` | A `file` part with an `audio/*` MIME type |
| `Unstable_TriggerItem`, `Unstable_DirectiveFormatter`, `ComposerPrimitive.Unstable_TriggerPopover` and siblings | The same names without the prefix |
| `submitOnEnter` on `ComposerPrimitive.Input` | `submitMode` |
| `autoSend`, `method` on `ThreadPrimitive.Suggestion` | `send`, `clearComposer` |
| `makeAssistantTool` and its family, `hitl()`, `hitlTool()`, `Interactables()` | [Toolkits](./toolkits.md) |
| `generativeTools` from the AI SDK adapter | `await new AISDKToolkit({ toolkit }).tools({ frontend })` |
| `@assistant-ui/react-generative-ui` | `@assistant-ui/generative-ui`, with the renderer in `@assistant-ui/generative-ui/react` |
| `initialThreadId` on thread list runtimes | `threadId`, which also follows later changes |
| `unstable_Provider` on a thread list adapter | `unstable_useAdapters` |

If work continues after the user may have switched threads, hold on to the original item instead of reading the main thread again:

```ts
import type { AssistantRuntime } from "@assistant-ui/react";

export async function renameCurrent(runtime: AssistantRuntime, title: string) {
  const { id } = runtime.threads.mainItem.getState();
  const item = runtime.threads.getItemById(id);
  await item.rename(title);
  return item.getState().title;
}
```

## 0.15

The codemod turns `aui.thread()` into `aui.thread`. The rest is by hand.

**Scope accessors are properties.** `aui.thread.getState()`, `aui.threads.switchToNewThread()`. An unavailable scope no longer throws when selected and is always truthy, so test its source:

```tsx
import { useAui } from "@assistant-ui/react";

export function useInThread() {
  const aui = useAui();
  return aui.thread.source != null;
}
```

**Context hooks are gone.** Read with `useAuiState`, act through `useAui`.

| Removed | Read | Act |
| --- | --- | --- |
| `useAssistantRuntime` | | `useAui()` |
| `useThread`, `useThreadRuntime` | `s.thread` | `aui.thread` |
| `useThreadList` | `s.threads` | `aui.threads` |
| `useThreadListItem`, `useThreadListItemRuntime` | `s.threadListItem` | `aui.threadListItem` |
| `useMessage`, `useMessageRuntime` | `s.message` | `aui.message` |
| `useComposer`, `useComposerRuntime` | `s.composer` | `aui.composer` |
| `useThreadComposer` | `s.thread.composer` | `aui.thread.composer()` |
| `useEditComposer` | `s.message.composer` | `aui.message.composer()` |
| `useMessagePart`, `useMessagePartRuntime` | `s.part` | `aui.part` |
| `useAttachment`, `useAttachmentRuntime` and the thread, edit and message variants | `s.attachment` | `aui.attachment` |
| `useThreadModelContext` | `s.thread.modelContext` | `aui.thread.getModelContext()` |

```tsx
// Before
const runtime = useAssistantRuntime();
const isRunning = useThread((t) => t.isRunning);
runtime.threads.switchToNewThread();
```

```tsx
import { useAui, useAuiState } from "@assistant-ui/react";

export function NewChatButton() {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  return (
    <button
      disabled={isRunning}
      onClick={() => aui.threads.switchToNewThread()}
    >
      New chat
    </button>
  );
}
```

A selector must return a primitive or a stable reference. `useThread((t) => ({ a: t.a }))` used to be common; split it into one `useAuiState` call per value.

**Providers take a config.** `useAui()` only reads the client. Scopes such as tools and suggestions go through `AuiConfig`:

```tsx
// Before
const aui = useAui({ tools: Tools({ toolkit }) });
return (
  <AssistantRuntimeProvider aui={aui} runtime={runtime}>
    {children}
  </AssistantRuntimeProvider>
);
```

```tsx
import {
  type AssistantRuntime,
  AssistantRuntimeProvider,
  AuiConfig,
  AuiProvider,
  Suggestions,
  Tools,
  type Toolkit,
  useAui,
} from "@assistant-ui/react";
import type { ReactNode } from "react";

export function Root(props: {
  runtime: AssistantRuntime;
  toolkit: Toolkit;
  children: ReactNode;
}) {
  const config = AuiConfig({ tools: Tools({ toolkit: props.toolkit }) });
  return (
    <AssistantRuntimeProvider runtime={props.runtime} config={config}>
      {props.children}
    </AssistantRuntimeProvider>
  );
}

export function Section({ children }: { children: ReactNode }) {
  const aui = useAui();
  const config = AuiConfig({ suggestions: Suggestions(["Summarize this"]) });
  return (
    <AuiProvider extends={aui} config={config}>
      {children}
    </AuiProvider>
  );
}
```

A nested `AuiProvider` must say what it does with the parent: `extends={aui}` adds to it, `extends={null}` ignores it. The second argument `useAui(scopes, { parent })` is removed; put the parent in `extends`.

**One thread switch event.** It fires for every listener, not only the item that changed, so filter inside a list item:

```tsx
import { useAuiEvent, useAuiState } from "@assistant-ui/react";

export function useOnSelected(onSelected: () => void) {
  const id = useAuiState((s) => s.threadListItem.id);
  useAuiEvent("threads.selectionChanged", ({ threadId }) => {
    if (threadId === id) onSelected();
  });
}
```

It also fires for new threads and when a deep-linked thread resolves, which the old pair did not.

**Two smaller ones.** `s.tools.tools[name]?.[0]` becomes `s.tools.toolUIs[name]?.[0]?.render`. In `groupPartByType`, the key `"mcp-app"` becomes `"standalone-tool-call"`.

## 0.14

**Renamed or removed.**

| Before | After |
| --- | --- |
| `useAssistantApi`, `useAssistantState`, `useAssistantEvent`, `AssistantIf` | `useAui`, `useAuiState`, `useAuiEvent`, `AuiIf` |
| `useLocalThreadRuntime` | `useLocalRuntime` |
| `unstable_useRemoteThreadListRuntime`, `unstable_useCloudThreadListAdapter`, `unstable_RemoteThreadListAdapter`, `unstable_InMemoryThreadListAdapter` | The same names without `unstable_` |
| `runtime.threadList` | `runtime.threads` |
| `runtime.switchToNewThread()`, `runtime.switchToThread(id)` | The same methods on `runtime.threads` |
| `runtime.registerModelConfigProvider(p)` | `runtime.registerModelContextProvider(p)` |
| `runtime.reset({ initialMessages })` | `runtime.thread.reset(initialMessages)` |
| `thread.startRun(parentId)` | `thread.startRun({ parentId })` |
| `thread.unstable_resumeRun`, `thread.unstable_loadExternalState` | `thread.resumeRun`, `thread.importExternalState` |
| `thread.getModelConfig()` | `thread.getModelContext()` |
| `s.message.submittedFeedback` | `s.message.metadata.submittedFeedback` |
| `options.config` in a `ChatModelAdapter` | `options.context` |
| `getExternalStoreMessage(m)` | `getExternalStoreMessages(m)`, which returns an array |
| `toAISDKTools(tools)` | `toToolsJSONSchema(tools)` from `assistant-stream`; pass `{ filter: () => true }` to keep disabled and backend tools |

**Iterators take a render function.** `components` still works in 0.16 but is deprecated.

```tsx
// Before
<ThreadPrimitive.Messages
  components={{ UserMessage, EditComposer, AssistantMessage }}
/>;
```

```tsx
import { MessagePrimitive, ThreadPrimitive } from "@assistant-ui/react";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";

export const Messages = () => (
  <ThreadPrimitive.Messages>
    {({ message }) => {
      if (message.composer.isEditing) return <EditComposer />;
      if (message.role === "user") return <UserMessage />;
      return <AssistantMessage />;
    }}
  </ThreadPrimitive.Messages>
);

export const Parts = () => (
  <MessagePrimitive.Parts>
    {({ part }) => {
      if (part.type === "text") return <MarkdownText />;
      if (part.type === "tool-call")
        return part.toolUI ?? <ToolFallback {...part} />;
      return null;
    }}
  </MessagePrimitive.Parts>
);
```

Returning `null` from `MessagePrimitive.Parts` still renders a registered tool or data renderer. Return `<></>` to render nothing. `ThreadPrimitive.Suggestions`, `ThreadListPrimitive.Items` and `ComposerPrimitive.Attachments` follow the same pattern, as in `{() => <SuggestionItem />}`.

## 0.13

`ThreadPrimitive.ViewportSlack` is gone, along with `fillClampThreshold` and `fillClampOffset` on `MessagePrimitive.Root`. Put the clamp on the viewport:

```tsx
import { ThreadPrimitive } from "@assistant-ui/react";
import type { ReactNode } from "react";

export const Viewport = ({ children }: { children: ReactNode }) => (
  <ThreadPrimitive.Viewport
    turnAnchor="top"
    topAnchorMessageClamp={{ tallerThan: "10em", visibleHeight: "6em" }}
  >
    {children}
  </ThreadPrimitive.Viewport>
);
```

## 0.12

The unified state API replaced one hook per scope. The codemods rename the hooks and events; go straight to the [0.15](#015) forms for everything else. Without a codemod:

- `useMessageUtils` becomes `useAuiState((s) => s.message.isHovering)` or `s.message.isCopied`, with `aui.message.setIsHovering()` and `aui.message.setIsCopied()` to write.
- `useToolUIs` and `useToolUIsStore` have no equivalent. Register renderers in a [toolkit](./toolkits.md).
- Event names are camelCase: `thread.runStart`, `thread.runEnd`, `thread.modelContextUpdate`, `composer.attachmentAdd`. `thread.initialize` and `composer.send` did not change.

## 0.11 and earlier

- **0.11:** every `ContentPart` name became `MessagePart` (`ToolCallContentPart` to `ToolCallMessagePart`, `ContentPartPrimitive` to `MessagePartPrimitive`), and `MessagePrimitive.Content` became `MessagePrimitive.Parts`. The codemod handles both.
- **0.9:** the edge runtime package was split. The codemod handles the imports.
- **0.8:** styled components left the npm packages. `@assistant-ui/react-ui` and `@assistant-ui/styles` no longer receive releases. Remove them and add [elements](../../elements/SKILL.md). Do not run `codemod v0-8/ui-package-split`, because it moves code onto `@assistant-ui/react-ui`.

## Copied elements

The CLI copies styled components into the project, so package updates never change them.

- Runtime-connected files are at `components/assistant-ui/elements/<name>.aui.tsx` and import as `@/components/assistant-ui/elements/thread.aui`. Renderers and props-driven elements omit the suffix, such as `@/components/assistant-ui/elements/markdown-text`. Older projects have them directly in `components/assistant-ui/`.
- An old copy keeps working only while the APIs it calls exist. After a jump across 0.14 or 0.15 it is usually faster to take the current source than to migrate the old file.
- To do that, commit first, install the current version with `npx shadcn@latest add @assistant-ui/thread`, move the project's edits over from the old file, update the imports, and delete the old file. [elements](../../elements/SKILL.md#update-a-copied-element) covers updating a file that is already in `elements/`.

## LangGraph

For code written before `@assistant-ui/react-langgraph` 0.7, `useLangGraphRuntime` owns the threads. Drop the `useCloudThreadListRuntime` wrapper and `useThreadListItemRuntime`:

| Before | After |
| --- | --- |
| `threadListItemRuntime.initialize()` in `stream` | `const { externalId } = await initialize()`, from the second argument of `stream` |
| `onSwitchToThread` | `load(externalId, { signal })` |
| `onSwitchToNewThread` | `create()`, returning `{ externalId }` |
| `cloud` on the wrapper | `cloud` on `useLangGraphRuntime` |

Implement `create` and `load` together; with only one, switching threads does not work. The full current wiring is in [setup, LangGraph](../../setup/references/langgraph.md).

## Assistant Cloud

- **`assistant-cloud` 0.1 in `package.json`:** the runtime packages depend on 0.3, so the app ends up with two clients. Update `assistant-cloud` together with them.
- **Runs show "No model reported":** return the model and usage from the route through `messageMetadata`. See [telemetry](../../cloud/references/telemetry.md).
- **`@assistant-ui/cloud-ai-sdk`:** deprecated, no further releases. Move `useCloudChat` to `useChatRuntime({ cloud })`. Stored threads use the same format and read back unchanged. Apps that keep their own `useChat` build on the `assistant-cloud` client; see [the migration page](https://www.assistant-ui.com/docs/cloud/migrate-cloud-ai-sdk).

## React 18

React 18 and 19 are supported; `@assistant-ui/react-ink` needs 19. On React 18, a plain function component silently drops a `ref`, and nothing in the typecheck reports it. The copied shadcn components are written for React 19, so check these copies and wrap the ones that are still plain functions in `forwardRef`: `Button`, `Input`, `Collapsible`, and `PopoverContent`. An older copy of `reasoning.tsx` and `reasoning.aui.tsx` needs the same for `ReasoningRoot`; the current ones already forward it. The symptoms are tooltips that never open, menus at the wrong position, and a page that jumps when reasoning collapses. The exact edits are in [React compatibility](https://www.assistant-ui.com/docs/migrations/react-compatibility).
