# State, actions and events in Svelte

`useAuiState`, `useAui` and `useAuiEvent` use the nearest `provideAui`. Call them during component initialization.

## Contents

- [Read state](#read-state)
- [Scopes](#scopes)
- [Call actions](#call-actions)
- [React to events](#react-to-events)
- [Change the config](#change-the-config)

## Read state

`useAuiState(selector)` returns an object whose `current` is the selected value. Reading `current` in markup, `$derived` or `$effect` tracks it.

```svelte title="src/lib/ThreadStatus.svelte"
<script lang="ts">
  import { useAuiState } from "@assistant-ui/svelte";

  const isRunning = useAuiState((s) => s.thread.isRunning);
  const messages = useAuiState((s) => s.thread.messages);
  const userTurns = $derived(
    messages.current.filter((message) => message.role === "user").length,
  );
</script>

<p>{isRunning.current ? "Responding" : `${userTurns} questions so far`}</p>
```

- Select a primitive or an existing reference. A selector that builds an object or array updates its dependents on every store change; select the source and use `$derived`, as above.
- Returning `s` itself throws. So does reading a scope that is missing; `s.optional.message?.role` is `undefined` instead.

## Scopes

Every scope is state (`s.<scope>`), methods (`aui.<scope>`) and events. Components do not change the scope; a handle does:

| Handle | Scope it adds |
| --- | --- |
| None | `threads`, `thread`, `composer` (the thread composer), `threadListItem` (the selected thread), `suggestions`, `modelContext`, `tools` |
| `threadMessages().item(index)` | `message`; `composer` is now that message's edit composer |
| `messageParts({ item }).item(index)` | `part`, next to the message's scopes |
| `threadList().item(index)` | `threadListItem` for that row |

Pass the handle as `useAuiState(selector, { item })`. A handle also has a client of its own: `item.aui.message.reload()` regenerates that message.

## Call actions

`useAui()` returns one stable client. Use it in handlers; `getState()` on a scope is a one-off read.

```svelte title="src/lib/QuickActions.svelte"
<script lang="ts">
  import { useAui, useAuiState } from "@assistant-ui/svelte";

  const aui = useAui();
  const canStop = useAuiState(
    (s) => s.thread.isRunning && s.thread.capabilities.cancel,
  );

  const addToDraft = (text: string) => {
    const draft = aui.composer.getState().text;
    aui.composer.setText(draft ? `${draft}\n${text}` : text);
  };
</script>

<button type="button" onclick={() => aui.thread.append("Summarize this page")}>
  Summarize
</button>
<button type="button" onclick={() => addToDraft("Use a table.")}>
  Add a hint
</button>
<button
  type="button"
  disabled={!canStop.current}
  onclick={() => aui.thread.cancelRun()}
>
  Stop
</button>
```

| Goal | Call |
| --- | --- |
| Send a prompt without touching the draft | `aui.thread.append(text)` |
| Send the draft | `aui.composer.send()` |
| Switch or start a thread | `aui.threads.switchToThread(id)`, `aui.threads.switchToNewThread()` |
| Rename, archive, delete a listed thread | `item.aui.threadListItem.rename(title)`, `.archive()`, `.delete()` |
| Regenerate an answer | `item.aui.message.reload()` |
| Edit a user message | `item.aui.composer.beginEdit()`, `setText()`, `send()` |
| Rate an answer | `item.aui.message.submitFeedback({ type: "positive" })`, with a feedback adapter |

Before you offer an action, check `s.thread.capabilities`.

## React to events

`useAuiEvent` subscribes for the component's lifetime.

```svelte title="src/lib/ChatAnalytics.svelte"
<script lang="ts">
  import { useAuiEvent } from "@assistant-ui/svelte";

  useAuiEvent("thread.runEnd", ({ threadId }) => {
    console.log("reply finished in", threadId);
  });

  useAuiEvent({ scope: "*", event: "message.error" }, ({ messageId }) => {
    console.error("Response failed", messageId);
  });
</script>
```

A plain name listens on the scope the component sees, so `"thread.runEnd"` covers the selected thread. `scope: "*"` covers every thread and message below the provider. Others you are likely to need: `threads.selectionChanged`, `thread.runStart`, `composer.send`, `composer.attachmentAddError`, `message.copied`.

## Change the config

`provideAui(config)` reads a plain config once. Pass a function to keep it live: a key that stays keeps its state while its options update, and adding or removing a key mounts or unmounts that scope.

```svelte title="src/lib/PageAssistant.svelte"
<script lang="ts">
  import { AISDKChat } from "@assistant-ui/ai-sdk";
  import { Suggestions } from "@assistant-ui/core/store";
  import { AuiConfig, provideAui } from "@assistant-ui/svelte";
  import type { Snippet } from "svelte";

  let { prompts, children }: { prompts: string[]; children: Snippet } =
    $props();

  provideAui(() =>
    AuiConfig({
      threads: AISDKChat(),
      suggestions: Suggestions(prompts),
    }),
  );
</script>

{@render children()}
```

A chat reads its `id` and initial `messages` once, when it is created. To replace those, remount the component with `{#key id}`.

To add scopes for part of a page, call `provideAui(config, { extends: useAui() })` in a component there. It inherits everything it does not define. `extends` is read once, at mount.
