# State, actions and events

## Contents

- [Read state](#read-state)
- [Scopes](#scopes)
- [Call actions](#call-actions)
- [React to events](#react-to-events)
- [Change the config](#change-the-config)

## Read state

`useAuiState(selector)` returns a computed ref of the selected value. Call it in `setup`, below an `AuiProvider`.

```vue title="app/components/ThreadStatus.vue"
<script setup lang="ts">
import { AuiIf, useAuiState } from "@assistant-ui/vue";
import { computed } from "vue";

const isRunning = useAuiState((s) => s.thread.isRunning);
const messages = useAuiState((s) => s.thread.messages);
const userTurns = computed(
  () => messages.value.filter((message) => message.role === "user").length,
);
</script>

<template>
  <p>{{ isRunning ? "Responding" : `${userTurns} questions so far` }}</p>
  <AuiIf :condition="(s) => s.thread.isEmpty">
    <p>Ask anything to begin.</p>
  </AuiIf>
</template>
```

- Select a primitive or an existing reference. A selector that builds an object or array gives dependents a new value on every store update; select the source and derive with `computed`, as above.
- Call it once per value. Returning `s` itself throws.
- `AuiIf` is the template form for a boolean selector.
- A selector may read refs and props. It re-runs when they change.

## Scopes

Every scope is state (`s.<scope>`), methods (`aui.<scope>`) and events. Where a component is rendered decides which item it sees:

| Placement | Scope |
| --- | --- |
| Under the provider | `threads`, `thread`, `composer` (the thread composer), `threadListItem` (the selected thread), `suggestions`, `modelContext`, `tools`, `dataRenderers` |
| In a `ThreadPrimitiveMessages` row | `message`; `composer` is now that message's edit composer |
| In `MessagePrimitiveParts` | `part` |
| In `ComposerPrimitiveAttachments` or `MessagePrimitiveAttachments` | `attachment` |
| In `ThreadPrimitiveSuggestions` | `suggestion` |
| In `ThreadListPrimitiveItems` | `threadListItem` for that row |

Reading a missing scope throws. For a component used in both places, read it through `s.optional`: `useAuiState((s) => s.optional.message?.role)`.

To iterate yourself, for example to sort or filter, wrap each row in the provider the primitive would have used and key it by id: `MessageByIdProvider` (`id`), `PartByIndexProvider` (`index`), `AttachmentByIndexProvider` (`source`, `index`), `SuggestionByIndexProvider` (`index`), `ThreadListItemByIndexProvider` (`index`, `archived`).

Fields and methods of every scope are listed in the [state reference](https://www.assistant-ui.com/docs/vue/api-reference/state).

## Call actions

`useAui()` returns one stable client. Capture it in `setup` and use it in handlers; `getState()` on a scope is a one-off read.

```vue title="app/components/QuickActions.vue"
<script setup lang="ts">
import { useAui, useAuiState } from "@assistant-ui/vue";

const aui = useAui();
const canStop = useAuiState(
  (s) => s.thread.isRunning && s.thread.capabilities.cancel,
);

const addToDraft = (text: string) => {
  const draft = aui.composer.getState().text;
  aui.composer.setText(draft ? `${draft}\n${text}` : text);
};
</script>

<template>
  <button type="button" @click="aui.thread.append('Summarize this page')">
    Summarize
  </button>
  <button type="button" @click="addToDraft('Use a table.')">Add a hint</button>
  <button type="button" :disabled="!canStop" @click="aui.thread.cancelRun()">
    Stop
  </button>
</template>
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

Primitives already disable themselves when an action is unavailable. For your own buttons, check `s.thread.capabilities` (`edit`, `reload`, `cancel`, `attachments`, `queue`, `answerToolCall`).

## React to events

`useAuiEvent` subscribes until the component unmounts and causes no re-render.

```vue title="app/components/ChatAnalytics.vue"
<script setup lang="ts">
import { useAuiEvent } from "@assistant-ui/vue";

const emit = defineEmits<{ finished: [threadId: string] }>();

useAuiEvent("thread.runEnd", ({ threadId }) => emit("finished", threadId));

useAuiEvent({ scope: "*", event: "message.error" }, ({ messageId }) => {
  console.error("Response failed", messageId);
});
</script>

<template>
  <slot />
</template>
```

A plain name listens on the scope the component sees, so `"thread.runEnd"` covers the selected thread. `scope: "*"` covers every thread and message below the provider. Events you are likely to need: `threads.selectionChanged`, `thread.runStart`, `thread.runEnd`, `composer.send`, `composer.attachmentAddError`, `message.error`, `message.copied`, `thread.historyWriteError`. The [event reference](https://www.assistant-ui.com/docs/vue/api-reference/events) has every payload.

## Change the config

`AuiProvider` watches its `config`. A key that stays keeps its state while its options update; adding or removing a key mounts or unmounts that scope. Pass a computed config to follow Vue state:

```vue title="app/components/Assistant.client.vue"
<script setup lang="ts">
import { AISDKChat } from "@assistant-ui/ai-sdk";
import { Suggestions } from "@assistant-ui/core/store";
import { AuiConfig, AuiProvider } from "@assistant-ui/vue";
import { computed } from "vue";
import Thread from "~/components/assistant-ui/thread.vue";

const props = defineProps<{ prompts: string[] }>();

const config = computed(() =>
  AuiConfig({
    threads: AISDKChat(),
    suggestions: Suggestions(props.prompts),
  }),
);
</script>

<template>
  <AuiProvider :config="config">
    <div class="h-dvh"><Thread /></div>
  </AuiProvider>
</template>
```

A chat reads its `id`, initial `messages` and transport once, when it is created. To replace those, remount the provider with a new `key`.

To add scopes for part of a page, nest a provider. It inherits everything it does not define:

```vue title="app/components/PageSuggestions.vue"
<script setup lang="ts">
import { Suggestions } from "@assistant-ui/core/store";
import { AuiConfig, AuiProvider, useAui } from "@assistant-ui/vue";

const aui = useAui();
const config = AuiConfig({
  suggestions: Suggestions(["Summarize this page"]),
});
</script>

<template>
  <AuiProvider :config="config" :extends="aui">
    <slot />
  </AuiProvider>
</template>
```

`extends` is read once, at mount.
