# State, actions and events in Solid

## Contents

- [Read state](#read-state)
- [Scopes](#scopes)
- [Call actions](#call-actions)
- [React to events](#react-to-events)
- [Change the config](#change-the-config)

## Read state

`useAuiState(selector)` returns an accessor. Call the hook in a component below the provider, and call the accessor where the value is used.

```tsx title="src/ThreadStatus.tsx"
import { useAuiState } from "@assistant-ui/solid";
import { createMemo, Show } from "solid-js";

export const ThreadStatus = () => {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const messages = useAuiState((s) => s.thread.messages);
  const userTurns = createMemo(
    () => messages().filter((message) => message.role === "user").length,
  );

  return (
    <Show when={!isRunning()} fallback={<p>Responding</p>}>
      <p>{userTurns()} questions so far</p>
    </Show>
  );
};
```

- Select a primitive or an existing reference. A selector that builds an object or array updates its dependents on every store change; select the source and derive with `createMemo`, as above.
- Returning `s` itself throws. So does reading a scope that is missing; read `s.optional.message?.role` in a component that is used in both places.
- A selector may read signals and props. It re-runs when they change.

## Scopes

Every scope is state (`s.<scope>`), methods (`aui.<scope>`) and events. Where a component is rendered decides which item it sees:

| Placement | Scope |
| --- | --- |
| Under the provider | `threads`, `thread`, `composer` (the thread composer), `threadListItem` (the selected thread), `suggestions`, `modelContext`, `tools`, `dataRenderers` |
| In a `ThreadPrimitiveMessages` row | `message`; `composer` is now that message's edit composer |
| In a component of `MessagePrimitiveParts` | `part` |
| In `ComposerPrimitiveAttachments` or `MessagePrimitiveAttachments` | `attachment` |
| In `ThreadPrimitiveSuggestions` | `suggestion` |
| In `ThreadListPrimitiveItems` | `threadListItem` for that row |

To iterate yourself, for example to sort or filter, use `For` and wrap each row in the provider the primitive would have used: `MessageByIdProvider` (`id`), `PartByIndexProvider` (`index`), `AttachmentByIndexProvider` (`source`, `index`), `SuggestionByIndexProvider` (`index`), `ThreadListItemByIndexProvider` (`index`, `archived`).

## Call actions

`useAui()` returns one stable client. Use it in handlers; `getState()` on a scope is a one-off read.

```tsx title="src/QuickActions.tsx"
import { useAui, useAuiState } from "@assistant-ui/solid";

export const QuickActions = () => {
  const aui = useAui();
  const canStop = useAuiState(
    (s) => s.thread.isRunning && s.thread.capabilities.cancel,
  );

  const addToDraft = (text: string) => {
    const draft = aui.composer.getState().text;
    aui.composer.setText(draft ? `${draft}\n${text}` : text);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => aui.thread.append("Summarize this page")}
      >
        Summarize
      </button>
      <button type="button" onClick={() => addToDraft("Use a table.")}>
        Add a hint
      </button>
      <button
        type="button"
        disabled={!canStop()}
        onClick={() => aui.thread.cancelRun()}
      >
        Stop
      </button>
    </>
  );
};
```

| Goal | Call |
| --- | --- |
| Send a prompt without touching the draft | `aui.thread.append(text)` |
| Send the draft | `aui.composer.send()` |
| Switch or start a thread | `aui.threads.switchToThread(id)`, `aui.threads.switchToNewThread()` |
| Rename, archive, delete in a list row | `aui.threadListItem.rename(title)`, `.archive()`, `.delete()` |
| Regenerate, in an assistant row | `aui.message.reload()` |
| Edit, in a user row | `aui.composer.beginEdit()`, `setText()`, `send()` |
| Rate an answer | `aui.message.submitFeedback({ type: "positive" })`, with a feedback adapter |

To change state when a component appears, run the action in `onSettled`, not while it renders. Before you offer an action, check `s.thread.capabilities`.

## React to events

`useAuiEvent` subscribes until its owner is disposed and causes no update by itself.

```tsx title="src/ChatAnalytics.tsx"
import { useAuiEvent } from "@assistant-ui/solid";

export const ChatAnalytics = () => {
  useAuiEvent("thread.runEnd", ({ threadId }) => {
    console.log("reply finished in", threadId);
  });

  useAuiEvent({ scope: "*", event: "message.error" }, ({ messageId }) => {
    console.error("Response failed", messageId);
  });

  return null;
};
```

A plain name listens on the scope the component sees, so `"thread.runEnd"` covers the selected thread. `scope: "*"` covers every thread and message below the provider. Others you are likely to need: `threads.selectionChanged`, `thread.runStart`, `composer.send`, `composer.attachmentAddError`, `message.copied`.

## Change the config

The `config` prop is live. A key that stays keeps its state while its options update; adding or removing a key mounts or unmounts that scope. Build the config inside the JSX, so that it follows the props it reads:

```tsx title="src/PageAssistant.tsx"
import { AISDKChat } from "@assistant-ui/ai-sdk";
import { Suggestions } from "@assistant-ui/core/store";
import { AuiConfig, AuiProvider } from "@assistant-ui/solid";
import { Prompts } from "./Prompts";
import { Thread } from "./Thread";

export const PageAssistant = (props: { prompts: string[] }) => (
  <AuiProvider
    config={AuiConfig({
      threads: AISDKChat(),
      suggestions: Suggestions(props.prompts),
    })}
  >
    <Prompts />
    <Thread />
  </AuiProvider>
);
```

A chat reads its `id`, initial `messages` and transport once, when it is created. To replace those, remount the provider.

To add scopes for part of a page, nest a provider with `extends={useAui()}`. It inherits everything it does not define. `extends` is read once, at mount.
