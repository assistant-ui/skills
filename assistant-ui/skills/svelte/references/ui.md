# Svelte builders and markup

A builder is a function that you call during component initialization. It returns the state attributes and handlers one element needs; the element, its layout and its styles are yours.

## Contents

- [All builders](#all-builders)
- [Message parts and Markdown](#message-parts-and-markdown)
- [Edit, copy, regenerate, branch](#edit-copy-regenerate-branch)
- [Suggestions](#suggestions)
- [Thread list](#thread-list)
- [Scrolling](#scrolling)
- [Add your own handler](#add-your-own-handler)
- [Without a builder](#without-a-builder)

## All builders

| Area | Builders | Use on |
| --- | --- | --- |
| Composer | `composerInput` (`submitOnEnter`) | `<textarea {...input.props}>` |
| | `composerSend`, `composerCancel` | `<button {...send.props}>` |
| Action bar | `actionBarCopy`, `actionBarEdit`, `actionBarReload` | `<button>` |
| Branch picker | `branchPickerPrevious`, `branchPickerNext` | `<button>` |
| Suggestions | `suggestionTrigger` (`index`, `send`) | `<button>` |
| Thread list | `threadListNew`, `threadListItemTrigger` | `<button>` |
| Viewport | `threadViewport`, `threadViewportFooter` | `{@attach viewport.attach}` on the scroll container and its footer |
| | `threadScrollToBottom` | `<button>` |
| Lists | `threadMessages`, `messageParts`, `threadList` | `{#each}`, unkeyed, with an `item(index)` handle per row |

Every builder for a message, a part or a thread row takes that handle as `item`. Without it, a builder uses the nearest provider, so `composerSend()` is the thread's composer and `composerSend({ item })` the edit composer of one message.

## Message parts and Markdown

Branch on `part.type`: `text`, `reasoning`, `tool-call`, `image`, `file`, `source`, `data`. A part you do not handle shows nothing. `markdown-it` renders text; it escapes raw HTML and drops `javascript:` links by default. Install it with `@types/markdown-it`:

```svelte title="src/lib/Parts.svelte"
<script lang="ts">
  import { messageParts, type MessageItem } from "@assistant-ui/svelte";
  import MarkdownIt from "markdown-it";
  import ToolCall from "./ToolCall.svelte";

  let { item }: { item: MessageItem } = $props();

  // The handle belongs to this position in the list and never changes.
  // svelte-ignore state_referenced_locally
  const parts = messageParts({ item });

  const markdown = new MarkdownIt({ linkify: true });
  const safeUrl = (url: string) =>
    /^https?:\/\//i.test(url) ? url : undefined;
</script>

{#each parts.items as part, index}
  {#if part.type === "text"}
    <div>{@html markdown.render(part.text)}</div>
  {:else if part.type === "reasoning"}
    <details open={part.status.type === "running"}>
      <summary>Reasoning</summary>
      <p style="white-space: pre-line">{part.text}</p>
    </details>
  {:else if part.type === "tool-call"}
    <ToolCall item={parts.item(index)} />
  {:else if part.type === "image"}
    <img src={part.image} alt={part.filename ?? ""} />
  {:else if part.type === "file" && part.mimeType.startsWith("image/")}
    <img src={part.data} alt={part.filename ?? ""} />
  {:else if part.type === "file"}
    <span>{part.filename ?? "File"}</span>
  {:else if part.type === "source" && part.sourceType === "url"}
    <a href={safeUrl(part.url)} rel="noopener noreferrer">
      {part.title ?? part.url}
    </a>
  {/if}
{/each}
```

The text and the URLs come from a model: do not turn on the `html` option of `markdown-it` without a sanitizer, and keep the protocol check. An image that a model generates arrives as a `file` part. `ToolCall` is in [tools](./tools.md#draw-a-tool-call).

## Edit, copy, regenerate, branch

A message has its own edit composer, so the composer builders with its `item` build the edit form:

```svelte title="src/lib/MessageRow.svelte"
<script lang="ts">
  import {
    actionBarCopy,
    actionBarEdit,
    actionBarReload,
    branchPickerNext,
    branchPickerPrevious,
    composerCancel,
    composerInput,
    composerSend,
    useAuiState,
    type MessageItem,
  } from "@assistant-ui/svelte";
  import Parts from "./Parts.svelte";

  let { item }: { item: MessageItem } = $props();

  // The handle belongs to this position in the list and never changes.
  // svelte-ignore state_referenced_locally
  const scope = { item };

  const role = useAuiState((s) => s.message.role, scope);
  const isEditing = useAuiState((s) => s.composer.isEditing, scope);
  const branchNumber = useAuiState((s) => s.message.branchNumber, scope);
  const branchCount = useAuiState((s) => s.message.branchCount, scope);
  const input = composerInput(scope);
  const discard = composerCancel(scope);
  const save = composerSend(scope);
  const copy = actionBarCopy(scope);
  const edit = actionBarEdit(scope);
  const reload = actionBarReload(scope);
  const previous = branchPickerPrevious(scope);
  const next = branchPickerNext(scope);
</script>

<article data-role={role.current}>
  {#if isEditing.current}
    <textarea {...input.props} aria-label="Edit message"></textarea>
    <button {...discard.props}>Discard</button>
    <button {...save.props}>Save</button>
  {:else}
    <Parts {item} />
  {/if}

  <button {...copy.props}>{copy.isCopied ? "Copied" : "Copy"}</button>
  {#if role.current === "user"}
    <button {...edit.props}>Edit</button>
  {:else}
    <button {...reload.props}>Regenerate</button>
  {/if}
  {#if branchCount.current > 1}
    <button {...previous.props}>Previous</button>
    {branchNumber.current} / {branchCount.current}
    <button {...next.props}>Next</button>
  {/if}
</article>
```

Saving an edit and regenerating both keep the old version as a branch. For ratings, call `item.aui.message.submitFeedback(...)`.

## Suggestions

Iterate the prompts from the config's `suggestions` key, and give each button its index:

```svelte title="src/lib/Prompt.svelte"
<script lang="ts">
  import { suggestionTrigger, useAuiState } from "@assistant-ui/svelte";

  let { index }: { index: number } = $props();

  // svelte-ignore state_referenced_locally
  const trigger = suggestionTrigger({ index, send: true });
  const title = useAuiState((s) => s.suggestions.suggestions[index]?.title);
</script>

<button {...trigger.props}>{title.current}</button>
```

```svelte title="src/lib/Prompts.svelte"
<script lang="ts">
  import { useAuiState } from "@assistant-ui/svelte";
  import Prompt from "./Prompt.svelte";

  const isEmpty = useAuiState((s) => s.thread.isEmpty);
  const prompts = useAuiState((s) => s.suggestions.suggestions);
</script>

{#if isEmpty.current}
  {#each prompts.current as _, index}
    <Prompt {index} />
  {/each}
{/if}
```

Without `send` the prompt goes into the composer.

## Thread list

Needs a runtime with several threads, such as `AISDKThreads()`:

```svelte title="src/lib/ThreadList.svelte"
<script lang="ts">
  import { threadList, threadListNew } from "@assistant-ui/svelte";
  import ThreadRow from "./ThreadRow.svelte";

  const threads = threadList();
  const newThread = threadListNew();
</script>

<nav aria-label="Conversations">
  <button {...newThread.props}>New chat</button>
  {#each threads.ids as _, index}
    <ThreadRow item={threads.item(index)} />
  {/each}
</nav>
```

```svelte title="src/lib/ThreadRow.svelte"
<script lang="ts">
  import {
    threadListItemTrigger,
    useAuiState,
    type ThreadListItem,
  } from "@assistant-ui/svelte";

  let { item }: { item: ThreadListItem } = $props();

  // The handle belongs to this position in the list and never changes.
  // svelte-ignore state_referenced_locally
  const { aui } = item;
  // svelte-ignore state_referenced_locally
  const trigger = threadListItemTrigger({ item });
  // svelte-ignore state_referenced_locally
  const title = useAuiState((s) => s.threadListItem.title, { item });
</script>

<div>
  <button {...trigger.props}>{title.current || "New chat"}</button>
  <button type="button" onclick={() => aui.threadListItem.archive()}>
    Archive
  </button>
  <button type="button" onclick={() => aui.threadListItem.delete()}>
    Delete
  </button>
</div>
```

- The open thread's button carries `data-active="true"` and `aria-current="true"`.
- `threadList({ archived: true })` lists archived threads; call `unarchive()` there. `rename(title)` is on the same scope.
- Without `cloud` the list is gone after a reload. A thread you switch away from keeps streaming.

## Scrolling

`threadViewport()` follows new content while the reader is at the bottom, scrolls down when a run starts, and stops when the reader scrolls up. The options `autoScroll`, `scrollToBottomOnInitialize`, `scrollToBottomOnRunStart` and `scrollToBottomOnThreadSwitch` turn single behaviors off. Pass the viewport to the builders that work with it:

```svelte title="src/lib/Scroller.svelte"
<script lang="ts">
  import {
    threadScrollToBottom,
    threadViewport,
    threadViewportFooter,
  } from "@assistant-ui/svelte";
  import type { Snippet } from "svelte";

  let { children, composer }: { children: Snippet; composer: Snippet } =
    $props();

  const viewport = threadViewport();
  const footer = threadViewportFooter({ viewport });
  const scrollDown = threadScrollToBottom({ viewport });
</script>

<div {@attach viewport.attach} style="height: 100dvh; overflow-y: auto">
  {@render children()}
  <div {@attach footer.attach} style="position: sticky; bottom: 0">
    <button {...scrollDown.props}>Jump to latest</button>
    {@render composer()}
  </div>
</div>
```

The scroll container needs a bounded height. The button is disabled at the bottom, and the footer adds its height to the area that counts as the bottom, which a sticky composer needs.

## Add your own handler

An `onclick` next to the spread replaces the builder's handler. To run both, call it from yours. An event that you `preventDefault()` before you pass it on does nothing:

```svelte title="src/lib/ConfirmedReload.svelte"
<script lang="ts">
  import { actionBarReload, type MessageItem } from "@assistant-ui/svelte";

  let { item }: { item: MessageItem } = $props();

  // svelte-ignore state_referenced_locally
  const reload = actionBarReload({ item });
</script>

<button
  {...reload.props}
  onclick={(event) => {
    if (!confirm("Replace this answer?")) event.preventDefault();
    reload.props.onclick(event);
  }}
>
  Regenerate
</button>
```

## Without a builder

Read the state and call the action. Attachments, for example:

```svelte title="src/lib/Attachments.svelte"
<script lang="ts">
  import { useAui, useAuiState } from "@assistant-ui/svelte";

  const aui = useAui();
  const attachments = useAuiState((s) => s.composer.attachments);
  const supported = useAuiState((s) => s.thread.capabilities.attachments);
  let error = $state("");

  const add = async (event: Event & { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    error = "";
    for (const file of input.files ?? []) {
      try {
        await aui.composer.addAttachment(file);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    }
    input.value = "";
  };
</script>

{#if supported.current}
  <input type="file" aria-label="Attach files" multiple onchange={add} />
{/if}
{#each attachments.current as attachment, index (attachment.id)}
  <span>{attachment.name}</span>
  <button
    type="button"
    onclick={() => aui.composer.attachment({ index }).remove()}
  >
    Remove
  </button>
{/each}
{#if error}<p role="alert">{error}</p>{/if}
```

`addAttachment` rejects when the adapter does not accept the file. Sent files are in `s.message.attachments` of a user message. Every file type is accepted until you [limit it](../../runtime/references/vue-solid-svelte.md#limit-attachments).
