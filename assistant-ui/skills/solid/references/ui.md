# Solid components and primitives

Every component here is unstyled. You own the markup around it and the styles on it.

## Contents

- [Message parts](#message-parts)
- [Markdown](#markdown)
- [Edit, copy, regenerate, branch](#edit-copy-regenerate-branch)
- [Attachments](#attachments)
- [Suggestions](#suggestions)
- [Thread list](#thread-list)
- [Scrolling](#scrolling)
- [Conventions](#conventions)
- [All exports](#all-exports)

## Message parts

`MessagePrimitiveParts` takes no children. It chooses a renderer per part in this order: a registered [tool or data UI](./tools.md), the entry of `components` for the part type (`text`, `reasoning`, `"tool-call"`, `image`, `file`, `source`, `data`), then `components.default`. Text without an entry renders as a paragraph. Any other type without one renders nothing and warns once in development.

A part component takes no props. It reads the part from its scope:

```tsx title="src/parts.tsx"
import { useAuiState } from "@assistant-ui/solid";
import { Match, Switch } from "solid-js";

export const Reasoning = () => {
  const text = useAuiState((s) =>
    s.part.type === "reasoning" ? s.part.text : "",
  );
  const isStreaming = useAuiState((s) => s.part.status.type === "running");

  return (
    <details open={isStreaming()}>
      <summary>Reasoning</summary>
      <p style="white-space: pre-line">{text()}</p>
    </details>
  );
};

export const ToolFallback = () => {
  const name = useAuiState((s) =>
    s.part.type === "tool-call" ? s.part.toolName : "",
  );
  const status = useAuiState((s) => s.part.status.type);

  return (
    <p>
      {name()}: {status()}
    </p>
  );
};

const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

export const OtherPart = () => {
  const part = useAuiState((s) => s.part);
  const image = () => {
    const value = part();
    if (value.type === "image") return value.image;
    return value.type === "file" && value.mimeType.startsWith("image/")
      ? value.data
      : undefined;
  };
  const link = () => {
    const value = part();
    return value.type === "source" && value.sourceType === "url"
      ? value
      : undefined;
  };
  const filename = () => {
    const value = part();
    return value.type === "file" ? (value.filename ?? "File") : undefined;
  };

  return (
    <Switch>
      <Match when={image()}>{(src) => <img src={src()} alt="" />}</Match>
      <Match when={link()}>
        {(source) => (
          <a href={safeUrl(source().url)} rel="noopener noreferrer">
            {source().title ?? source().url}
          </a>
        )}
      </Match>
      <Match when={filename()}>{(name) => <span>{name()}</span>}</Match>
    </Switch>
  );
};
```

A URL from a model is untrusted: keep the protocol check. An image that a model generates arrives as a `file` part, so check `mimeType` as above.

## Markdown

There is no Markdown component. Render text parts with a parser; `markdown-it` escapes raw HTML and drops `javascript:` links by default. Install it with `@types/markdown-it`:

```tsx title="src/MarkdownText.tsx"
import { useAuiState } from "@assistant-ui/solid";
import MarkdownIt from "markdown-it";
import { createMemo } from "solid-js";

const markdown = new MarkdownIt({ linkify: true });

export const MarkdownText = () => {
  const text = useAuiState((s) => (s.part.type === "text" ? s.part.text : ""));
  const html = createMemo(() => markdown.render(text()));

  return <div innerHTML={html()} />;
};
```

Do not turn on its `html` option without a sanitizer, because the text comes from a model.

## Edit, copy, regenerate, branch

A message row has its own edit composer as `s.composer`, so the composer primitives build the edit form there:

```tsx title="src/MessageRow.tsx"
import {
  ActionBarPrimitiveCopy,
  ActionBarPrimitiveEdit,
  ActionBarPrimitiveReload,
  BranchPickerPrimitiveCount,
  BranchPickerPrimitiveNext,
  BranchPickerPrimitiveNumber,
  BranchPickerPrimitivePrevious,
  ComposerPrimitiveCancel,
  ComposerPrimitiveInput,
  ComposerPrimitiveSend,
  MessagePrimitiveAttachments,
  MessagePrimitiveParts,
  MessagePrimitiveRoot,
  AttachmentPrimitiveName,
  useAuiState,
} from "@assistant-ui/solid";
import { Show } from "solid-js";
import { MarkdownText } from "./MarkdownText";
import { OtherPart, Reasoning, ToolFallback } from "./parts";

export const MessageRow = () => {
  const role = useAuiState((s) => s.message.role);
  const isEditing = useAuiState((s) => s.composer.isEditing);
  const isCopied = useAuiState((s) => s.message.isCopied);
  const branchCount = useAuiState((s) => s.message.branchCount);

  return (
    <MessagePrimitiveRoot data-role={role()}>
      <Show
        when={isEditing()}
        fallback={
          <Show
            when={role() === "user"}
            fallback={
              <MessagePrimitiveParts
                components={{
                  text: MarkdownText,
                  reasoning: Reasoning,
                  "tool-call": ToolFallback,
                  default: OtherPart,
                }}
              />
            }
          >
            <MessagePrimitiveParts components={{ default: OtherPart }} />
            <MessagePrimitiveAttachments>
              <AttachmentPrimitiveName />
            </MessagePrimitiveAttachments>
          </Show>
        }
      >
        <ComposerPrimitiveInput aria-label="Edit message" />
        <ComposerPrimitiveCancel>Discard</ComposerPrimitiveCancel>
        <ComposerPrimitiveSend>Save</ComposerPrimitiveSend>
      </Show>
      <ActionBarPrimitiveCopy>
        {isCopied() ? "Copied" : "Copy"}
      </ActionBarPrimitiveCopy>
      <Show
        when={role() === "user"}
        fallback={
          <ActionBarPrimitiveReload>Regenerate</ActionBarPrimitiveReload>
        }
      >
        <ActionBarPrimitiveEdit>Edit</ActionBarPrimitiveEdit>
      </Show>
      <Show when={branchCount() > 1}>
        <BranchPickerPrimitivePrevious>Previous</BranchPickerPrimitivePrevious>
        <BranchPickerPrimitiveNumber /> / <BranchPickerPrimitiveCount />
        <BranchPickerPrimitiveNext>Next</BranchPickerPrimitiveNext>
      </Show>
    </MessagePrimitiveRoot>
  );
};
```

Saving an edit and regenerating both keep the old version as a branch. There are no feedback, speech or export buttons and no action bar root: use a plain element, and call `aui.message.submitFeedback(...)` for ratings.

## Attachments

```tsx title="src/AttachmentRow.tsx"
import {
  AttachmentPrimitiveName,
  AttachmentPrimitiveRemove,
  AttachmentPrimitiveRoot,
  ComposerPrimitiveAddAttachment,
  ComposerPrimitiveAttachmentDropzone,
  ComposerPrimitiveAttachments,
  useAuiEvent,
} from "@assistant-ui/solid";
import { createSignal, Show, type ParentProps } from "solid-js";

export const AttachmentRow = (props: ParentProps) => {
  const [error, setError] = createSignal("");
  useAuiEvent("composer.attachmentAddError", ({ message }) => {
    setError(message);
  });

  return (
    <ComposerPrimitiveAttachmentDropzone>
      <ComposerPrimitiveAttachments>
        <AttachmentPrimitiveRoot>
          <AttachmentPrimitiveName />
          <AttachmentPrimitiveRemove>Remove</AttachmentPrimitiveRemove>
        </AttachmentPrimitiveRoot>
      </ComposerPrimitiveAttachments>
      <ComposerPrimitiveAddAttachment>Add file</ComposerPrimitiveAddAttachment>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      {props.children}
    </ComposerPrimitiveAttachmentDropzone>
  );
};
```

Put the composer input inside it as children, so files can be dropped on the input. Every file type is accepted until you [limit it](../../runtime/references/vue-solid-svelte.md#limit-attachments).

## Suggestions

Prompts from the config's `suggestions` key render through an iterator. Show them while the thread is empty:

```tsx title="src/Prompts.tsx"
import {
  SuggestionPrimitiveDescription,
  SuggestionPrimitiveTitle,
  SuggestionPrimitiveTrigger,
  ThreadPrimitiveSuggestions,
  useAuiState,
} from "@assistant-ui/solid";
import { Show } from "solid-js";

export const Prompts = () => {
  const isEmpty = useAuiState((s) => s.thread.isEmpty);

  return (
    <Show when={isEmpty()}>
      <ThreadPrimitiveSuggestions>
        <SuggestionPrimitiveTrigger send>
          <SuggestionPrimitiveTitle />
          <small>
            <SuggestionPrimitiveDescription />
          </small>
        </SuggestionPrimitiveTrigger>
      </ThreadPrimitiveSuggestions>
    </Show>
  );
};
```

Without `send` the prompt goes into the composer.

## Thread list

Needs a runtime with several threads, such as `AISDKThreads()`:

```tsx title="src/ThreadList.tsx"
import {
  ThreadListItemPrimitiveArchive,
  ThreadListItemPrimitiveDelete,
  ThreadListItemPrimitiveRoot,
  ThreadListItemPrimitiveTitle,
  ThreadListItemPrimitiveTrigger,
  ThreadListPrimitiveItems,
  ThreadListPrimitiveLoadMore,
  ThreadListPrimitiveNew,
  ThreadListPrimitiveRoot,
  useAuiState,
} from "@assistant-ui/solid";
import { Show } from "solid-js";

export const ThreadList = () => {
  const hasMore = useAuiState((s) => s.threads.hasMore);

  return (
    <ThreadListPrimitiveRoot role="group" aria-label="Conversations">
      <ThreadListPrimitiveNew>New chat</ThreadListPrimitiveNew>
      <ThreadListPrimitiveItems>
        <ThreadListItemPrimitiveRoot>
          <ThreadListItemPrimitiveTrigger>
            <ThreadListItemPrimitiveTitle fallback="New chat" />
          </ThreadListItemPrimitiveTrigger>
          <ThreadListItemPrimitiveArchive>
            Archive
          </ThreadListItemPrimitiveArchive>
          <ThreadListItemPrimitiveDelete>Delete</ThreadListItemPrimitiveDelete>
        </ThreadListItemPrimitiveRoot>
      </ThreadListPrimitiveItems>
      <Show when={hasMore()}>
        <ThreadListPrimitiveLoadMore>Load more</ThreadListPrimitiveLoadMore>
      </Show>
    </ThreadListPrimitiveRoot>
  );
};
```

- `<ThreadListPrimitiveItems archived>` iterates archived threads; offer `ThreadListItemPrimitiveUnarchive` there.
- There is no rename part: call `aui.threadListItem.rename(title)` from a component inside the row.
- Arrow keys move between triggers when `Root` and the item `Root` are both present.
- Without `cloud` the list is gone after a reload. A thread you switch away from keeps streaming.

## Scrolling

- `ThreadPrimitiveViewport` is the scroll container and needs a bounded height with `overflow-y: auto`. It follows new content while the reader is at the bottom. `autoScroll`, `scrollToBottomOnInitialize`, `scrollToBottomOnRunStart` and `scrollToBottomOnThreadSwitch` turn single behaviors off.
- `ThreadPrimitiveScrollToBottom` works only inside the viewport, and is disabled at the bottom.
- A sticky composer goes into `ThreadPrimitiveViewportFooter`, which adds its height to the area that counts as the bottom.
- For a disclosure that opens or closes inside the viewport, `useScrollLock` keeps the page from jumping during the animation.

## Conventions

- **Attributes and handlers** on a primitive go to its element. Your handler runs first, and `event.preventDefault()` in it stops the primitive's own action.
- **Disabled** state sets the native attribute. `disabled={false}` does not re-enable a part that is disabled by its own state.
- **`ComposerPrimitiveInput`** is a `textarea`. Enter sends and Shift+Enter adds a line; `submitOnEnter={false}` turns that off.
- **Iterators** (`Messages`, `Attachments`, `Suggestions`, `Items`) add no element and render their children once per item. A component inside reads the item from its scope.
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
