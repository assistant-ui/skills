# Vue components and primitives

Install the registry `thread` and edit it when the standard layout fits. Build from primitives when it does not. The registry files are built from the same primitives, so both can be mixed.

## Contents

- [Registry components](#registry-components)
- [Render other part types](#render-other-part-types)
- [Build with primitives](#build-with-primitives)
- [Message parts](#message-parts)
- [Edit, copy, regenerate, branch](#edit-copy-regenerate-branch)
- [Attachments](#attachments)
- [Suggestions](#suggestions)
- [Thread list](#thread-list)
- [Conventions](#conventions)
- [All exports](#all-exports)

## Registry components

`npx shadcn-vue@latest add @assistant-ui/thread @assistant-ui/thread-list` writes six files to `components/assistant-ui/`. They are yours to edit.

| File | Renders | To change it |
| --- | --- | --- |
| `thread.vue` | Empty state, suggestions, message list, scroll button, attachments, composer | Greeting and suggestion layout are in the template |
| `message.vue` | User and assistant rows, edit form, copy, regenerate, branches, error text | Add part slots here |
| `markdown-text.vue` | Text and reasoning through `markdown-it`, with raw HTML disabled | Pass a `highlight` function to the parser for code highlighting |
| `reasoning.vue` | Consecutive reasoning parts in one collapsible, open while streaming | `label` prop |
| `tool-fallback.vue` | A tool call without a registered renderer, including approval controls | Register a [tool UI](./tools.md) instead of editing it |
| `thread-list.vue` | New thread button, search, date groups, archive and delete menu | It has no rename, archived view or load-more button |

`Thread` fills its parent (`h-full`), so the parent needs a height, for example `h-dvh`. The files use the shadcn color tokens. In Tailwind v4 those must exist as `--color-*` (the `@theme inline` block that `shadcn-vue init` writes), because `markdown-text.vue` reads `--color-muted` and `--color-border` directly. The menu animates only when the app imports `tw-animate-css`.

In Nuxt, import the files explicitly (`~/components/assistant-ui/thread.vue`). Auto-import would register them as `AssistantUiThread`.

## Render other part types

The assistant row in `message.vue` has slots for text, reasoning and tool calls, so image, file and source parts render nothing. Add a component for them:

```vue title="app/components/OtherPart.vue"
<script setup lang="ts">
import { useAuiState } from "@assistant-ui/vue";

const part = useAuiState((s) => s.part);
const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);
</script>

<template>
  <img
    v-if="part.type === 'image'"
    :src="part.image"
    :alt="part.filename ?? 'Image'"
    class="max-w-full rounded-lg"
  />
  <img
    v-else-if="part.type === 'file' && part.mimeType.startsWith('image/')"
    :src="part.data"
    :alt="part.filename ?? 'Image'"
    class="max-w-full rounded-lg"
  />
  <span v-else-if="part.type === 'file'">{{ part.filename ?? "File" }}</span>
  <a
    v-else-if="part.type === 'source' && part.sourceType === 'url'"
    :href="safeUrl(part.url)"
    rel="noopener noreferrer"
    class="underline"
    >{{ part.title ?? part.url }}</a
  >
</template>
```

Then add `<template #default><OtherPart /></template>` next to the other slots of `MessagePrimitiveParts` in `message.vue`. A URL from a model is untrusted: keep the protocol check. An image that a model generates arrives as a `file` part.

## Build with primitives

```vue title="app/components/MinimalThread.vue"
<script setup lang="ts">
import {
  AuiIf,
  ComposerPrimitiveCancel,
  ComposerPrimitiveInput,
  ComposerPrimitiveSend,
  ThreadPrimitiveMessages,
  ThreadPrimitiveRoot,
  ThreadPrimitiveScrollToBottom,
  ThreadPrimitiveViewport,
  ThreadPrimitiveViewportFooter,
} from "@assistant-ui/vue";
import MessageRow from "./MessageRow.vue";
</script>

<template>
  <ThreadPrimitiveRoot class="h-dvh">
    <ThreadPrimitiveViewport class="flex h-full flex-col overflow-y-auto">
      <ThreadPrimitiveMessages>
        <MessageRow />
      </ThreadPrimitiveMessages>
      <ThreadPrimitiveViewportFooter class="sticky bottom-0 mt-auto p-4">
        <ThreadPrimitiveScrollToBottom class="disabled:invisible">
          Jump to latest
        </ThreadPrimitiveScrollToBottom>
        <div class="flex gap-2">
          <ComposerPrimitiveInput
            class="flex-1 resize-none"
            aria-label="Message"
            placeholder="Send a message"
            rows="1"
          />
          <AuiIf :condition="(s) => !s.composer.canCancel">
            <ComposerPrimitiveSend>Send</ComposerPrimitiveSend>
          </AuiIf>
          <AuiIf :condition="(s) => s.composer.canCancel">
            <ComposerPrimitiveCancel>Stop</ComposerPrimitiveCancel>
          </AuiIf>
        </div>
      </ThreadPrimitiveViewportFooter>
    </ThreadPrimitiveViewport>
  </ThreadPrimitiveRoot>
</template>
```

- `ThreadPrimitiveViewport` is the scroll container and needs a bounded height with `overflow-y-auto`. It follows new content while the reader is at the bottom. `autoScroll`, `scrollToBottomOnInitialize`, `scrollToBottomOnRunStart` and `scrollToBottomOnThreadSwitch` are separate boolean props, all `true` by default.
- `ThreadPrimitiveScrollToBottom` works only inside the viewport, and is disabled at the bottom.
- `ThreadPrimitiveMessages` renders its slot once per message and adds no element, so wrap it in the `ol` or `div` you want. `<TransitionGroup>` around it cannot animate the rows.
- `ComposerPrimitiveInput` is a `textarea`. Enter sends and Shift+Enter adds a line; `:submit-on-enter="false"` turns that off.

## Message parts

`MessagePrimitiveParts` chooses a renderer per part in this order: a registered tool or data UI, the slot named after the part type (`#text`, `#reasoning`, `#tool-call`, `#image`, `#file`, `#source`, `#data`), then `#default`. Text uses only `#text`, and without it renders as a plain paragraph. Any other type without a slot renders nothing and warns once in development. Inside a slot, a component reads the part with `useAuiState((s) => s.part)`.

```vue title="app/components/MessageRow.vue"
<script setup lang="ts">
import {
  AuiIf,
  ErrorPrimitiveMessage,
  ErrorPrimitiveRoot,
  MessagePrimitiveParts,
  MessagePrimitiveRoot,
  useAuiState,
} from "@assistant-ui/vue";
import MarkdownText from "~/components/assistant-ui/markdown-text.vue";
import Reasoning from "~/components/assistant-ui/reasoning.vue";
import ToolFallback from "~/components/assistant-ui/tool-fallback.vue";
import MessageActions from "./MessageActions.vue";
import OtherPart from "./OtherPart.vue";

const isUser = useAuiState((s) => s.message.role === "user");
</script>

<template>
  <MessagePrimitiveRoot class="px-4 py-2" :class="isUser && 'ml-auto'">
    <MessagePrimitiveParts v-if="isUser" />
    <MessagePrimitiveParts v-else>
      <template #text><MarkdownText /></template>
      <template #reasoning><Reasoning /></template>
      <template #tool-call><ToolFallback /></template>
      <template #default><OtherPart /></template>
    </MessagePrimitiveParts>
    <AuiIf
      :condition="
        (s) =>
          s.message.status?.type === 'incomplete' &&
          s.message.status.reason === 'error'
      "
    >
      <ErrorPrimitiveRoot><ErrorPrimitiveMessage /></ErrorPrimitiveRoot>
    </AuiIf>
    <MessageActions />
  </MessagePrimitiveRoot>
</template>
```

To put reasoning and tool calls in one disclosure, pass `:components="{ ChainOfThought: MyComponent }"` and build that component from `ChainOfThoughtPrimitiveAccordionTrigger` and `ChainOfThoughtPrimitiveParts` (slot prop `part`). Hide the parts yourself with `AuiIf` on `s.chainOfThought.collapsed`. `ToolGroup` and `ReasoningGroup` in the same prop wrap consecutive parts of one kind.

## Edit, copy, regenerate, branch

A message row has its own edit composer as `s.composer`, so the composer primitives build the edit form there:

```vue title="app/components/MessageActions.vue"
<script setup lang="ts">
import {
  ActionBarPrimitiveCopy,
  ActionBarPrimitiveEdit,
  ActionBarPrimitiveReload,
  AuiIf,
  BranchPickerPrimitiveCount,
  BranchPickerPrimitiveNext,
  BranchPickerPrimitiveNumber,
  BranchPickerPrimitivePrevious,
  ComposerPrimitiveCancel,
  ComposerPrimitiveInput,
  ComposerPrimitiveSend,
  useAuiState,
} from "@assistant-ui/vue";

const role = useAuiState((s) => s.message.role);
const isEditing = useAuiState((s) => s.composer.isEditing);
const isCopied = useAuiState((s) => s.message.isCopied);
</script>

<template>
  <div v-if="isEditing">
    <ComposerPrimitiveInput aria-label="Edit message" rows="2" />
    <ComposerPrimitiveCancel>Discard</ComposerPrimitiveCancel>
    <ComposerPrimitiveSend>Save</ComposerPrimitiveSend>
  </div>
  <div v-else class="flex gap-2">
    <ActionBarPrimitiveCopy>
      {{ isCopied ? "Copied" : "Copy" }}
    </ActionBarPrimitiveCopy>
    <ActionBarPrimitiveEdit v-if="role === 'user'">Edit</ActionBarPrimitiveEdit>
    <ActionBarPrimitiveReload v-else>Regenerate</ActionBarPrimitiveReload>
    <AuiIf :condition="(s) => s.message.branchCount > 1">
      <BranchPickerPrimitivePrevious aria-label="Previous version">
        Back
      </BranchPickerPrimitivePrevious>
      <span
        ><BranchPickerPrimitiveNumber /> / <BranchPickerPrimitiveCount
      /></span>
      <BranchPickerPrimitiveNext aria-label="Next version">
        Next
      </BranchPickerPrimitiveNext>
    </AuiIf>
  </div>
</template>
```

Saving an edit and regenerating both keep the old version as a branch. Replace the message body with the form while editing if you do not want both on screen, as `message.vue` does. There are no feedback, speech or export buttons and no action bar root: use a plain element, and call `aui.message.submitFeedback(...)` for ratings.

## Attachments

```vue title="app/components/AttachmentRow.vue"
<script setup lang="ts">
import {
  AttachmentPrimitiveName,
  AttachmentPrimitiveRemove,
  ComposerPrimitiveAddAttachment,
  ComposerPrimitiveAttachmentDropzone,
  ComposerPrimitiveAttachments,
  useAuiEvent,
} from "@assistant-ui/vue";
import { ref } from "vue";

const error = ref("");
useAuiEvent("composer.attachmentAddError", ({ message }) => {
  error.value = message;
});
</script>

<template>
  <ComposerPrimitiveAttachmentDropzone
    class="data-[dragging=true]:border-primary border"
  >
    <ComposerPrimitiveAttachments>
      <div class="flex gap-2">
        <AttachmentPrimitiveName />
        <AttachmentPrimitiveRemove aria-label="Remove attachment">
          Remove
        </AttachmentPrimitiveRemove>
      </div>
    </ComposerPrimitiveAttachments>
    <ComposerPrimitiveAddAttachment>Add file</ComposerPrimitiveAddAttachment>
    <p v-if="error" role="alert">{{ error }}</p>
    <slot />
  </ComposerPrimitiveAttachmentDropzone>
</template>
```

Sent attachments render with `MessagePrimitiveAttachments` in a user row. Every file type is accepted until you [limit it](../../runtime/references/vue-solid-svelte.md#limit-attachments).

## Suggestions

Prompts come from the config's `suggestions` key. The registry `thread.vue` shows them while the thread is empty. In your own layout:

```vue title="app/components/Prompts.vue"
<script setup lang="ts">
import {
  SuggestionPrimitiveDescription,
  SuggestionPrimitiveTitle,
  SuggestionPrimitiveTrigger,
  ThreadPrimitiveSuggestions,
} from "@assistant-ui/vue";
</script>

<template>
  <ThreadPrimitiveSuggestions>
    <SuggestionPrimitiveTrigger send class="rounded-lg border p-2">
      <SuggestionPrimitiveTitle />
      <span class="text-xs"><SuggestionPrimitiveDescription /></span>
    </SuggestionPrimitiveTrigger>
  </ThreadPrimitiveSuggestions>
</template>
```

Without `send` the prompt goes into the composer. For follow-ups generated after each answer, pass `adapters: { suggestion: createSuggestionAdapter({ complete }) }` to the runtime and leave the `suggestions` key out, because a configured list replaces generated ones.

## Thread list

The registry `thread-list.vue` covers switching, search, archive and delete. For your own list:

```vue title="app/components/MyThreadList.vue"
<script setup lang="ts">
import {
  AuiIf,
  ThreadListItemPrimitiveArchive,
  ThreadListItemPrimitiveRoot,
  ThreadListItemPrimitiveTitle,
  ThreadListItemPrimitiveTrigger,
  ThreadListPrimitiveItems,
  ThreadListPrimitiveLoadMore,
  ThreadListPrimitiveNew,
  ThreadListPrimitiveRoot,
} from "@assistant-ui/vue";
</script>

<template>
  <ThreadListPrimitiveRoot role="group" aria-label="Conversations">
    <ThreadListPrimitiveNew>New chat</ThreadListPrimitiveNew>
    <ThreadListPrimitiveItems>
      <ThreadListItemPrimitiveRoot class="data-[active=true]:bg-muted flex">
        <ThreadListItemPrimitiveTrigger class="flex-1 truncate text-left">
          <ThreadListItemPrimitiveTitle fallback="New chat" />
        </ThreadListItemPrimitiveTrigger>
        <ThreadListItemPrimitiveArchive>Archive</ThreadListItemPrimitiveArchive>
      </ThreadListItemPrimitiveRoot>
    </ThreadListPrimitiveItems>
    <AuiIf :condition="(s) => s.threads.hasMore">
      <ThreadListPrimitiveLoadMore>Load more</ThreadListPrimitiveLoadMore>
    </AuiIf>
  </ThreadListPrimitiveRoot>
</template>
```

- `<ThreadListPrimitiveItems archived>` iterates archived threads; offer `ThreadListItemPrimitiveUnarchive` there.
- There is no rename part: call `aui.threadListItem.rename(title)` from a component inside the item slot.
- Arrow keys move between triggers when `Root` and the item `Root` are both present.
- Without `cloud` the list starts with one thread titled "Main Thread" and is gone after a reload. A thread you switch away from keeps streaming.

## Conventions

- **Attributes and listeners** on a primitive go to its element: `class`, `aria-*`, `data-*`, `@click`. Your listener runs first, and `event.preventDefault()` in it stops the primitive's own action.
- **Disabled** state sets the native attribute, so `disabled:` classes work. `:disabled="false"` does not re-enable a part that is disabled by its own state.
- **Text parts** (`BranchPickerPrimitiveNumber`, `SuggestionPrimitiveTitle`, `AttachmentPrimitiveName`, `ThreadListItemPrimitiveTitle`, `ErrorPrimitiveMessage`) render no element. Wrap them to style them.
- **State attributes**: `data-active="true"` on thread list items and triggers, `data-copied` on the copy button, `data-dragging="true"` on the dropzone.

## All exports

| Family | Parts, each prefixed with the family name |
| --- | --- |
| `ThreadPrimitive` | `Root`, `Viewport`, `ViewportFooter`, `ScrollToBottom`, `Messages`, `Suggestions` |
| `MessagePrimitive` | `Root`, `Parts`, `Attachments` |
| `ComposerPrimitive` | `Input`, `Send`, `Cancel`, `Attachments`, `AddAttachment`, `AttachmentDropzone` |
| `ActionBarPrimitive` | `Copy`, `Edit`, `Reload` |
| `BranchPickerPrimitive` | `Previous`, `Next`, `Number`, `Count` |
| `AttachmentPrimitive` | `Root`, `Name`, `Thumb`, `Remove` |
| `SuggestionPrimitive` | `Trigger`, `Title`, `Description` |
| `ErrorPrimitive` | `Root`, `Message` |
| `ChainOfThoughtPrimitive` | `Parts`, `AccordionTrigger` |
| `ThreadListPrimitive` | `Root`, `New`, `Items` (`archived` prop), `LoadMore` |
| `ThreadListItemPrimitive` | `Root`, `Trigger`, `Title` (`fallback` prop), `Archive`, `Unarchive`, `Delete` |
