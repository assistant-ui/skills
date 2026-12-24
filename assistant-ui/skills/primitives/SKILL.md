---
name: primitives
description: "Builds custom chat UI from the unstyled primitives in @assistant-ui/react: ThreadPrimitive, MessagePrimitive, MessagePartPrimitive, ComposerPrimitive, ActionBarPrimitive, BranchPickerPrimitive, AttachmentPrimitive, SelectionToolbarPrimitive, SuggestionPrimitive, QueueItemPrimitive. Use when writing a thread, message, composer or action bar by hand, grouping reasoning and tool calls, or adding editing, branching, quoting, mentions, slash commands, suggestions, dictation controls, scroll behavior, styling hooks or virtualization. For ready-made styled components use elements; for markdown rendering use markdown."
license: MIT
---

# assistant-ui primitives

Primitives are unstyled React components that connect to the runtime: they read chat state from context, run the right action, and render one plain element each. You supply the layout and the classes.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Decide first

For a standard chat screen, install the styled `Thread` element with `npx shadcn@latest add @assistant-ui/thread` and edit the copied file ([elements](../elements/SKILL.md)). It is built from these primitives, so everything here also applies to editing it. Write a thread by hand when the layout is different enough that you would delete most of that file, or when the project does not use Tailwind and shadcn/ui.

## A complete custom thread

This file is a working chat: scrolling viewport, messages, parts, inline editing, attachments, send and stop, copy and regenerate, and a branch picker.

```tsx title="components/custom-thread.tsx"
"use client";

import {
  ActionBarPrimitive,
  AttachmentPrimitive,
  AuiIf,
  BranchPickerPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePartPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
} from "@assistant-ui/react";

// A source URL comes from the model, so allow only web links.
const webUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

export function CustomThread() {
  return (
    <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col">
      <ThreadPrimitive.Viewport className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-6">
        <AuiIf condition={(s) => s.thread.isEmpty}>
          <p className="m-auto text-xl">What can I help with?</p>
        </AuiIf>

        <ThreadPrimitive.Messages>
          {({ message }) => {
            if (message.composer.isEditing) return <EditComposer />;
            if (message.role === "user") return <UserMessage />;
            if (message.role === "assistant") return <AssistantMessage />;
            return null;
          }}
        </ThreadPrimitive.Messages>

        <ThreadPrimitive.ViewportFooter className="bg-background sticky bottom-0 mt-auto pb-4">
          <ThreadPrimitive.ScrollToBottom className="absolute -top-10 left-1/2 -translate-x-1/2 rounded-full border px-3 py-1 text-xs disabled:invisible">
            Scroll to bottom
          </ThreadPrimitive.ScrollToBottom>
          <Composer />
        </ThreadPrimitive.ViewportFooter>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="flex flex-col gap-2">
      <MessagePrimitive.Parts>
        {({ part }) => {
          switch (part.type) {
            case "text":
              return (
                <p className="whitespace-pre-wrap">
                  <MessagePartPrimitive.Text />
                  <MessagePartPrimitive.InProgress>
                    <span className="animate-pulse"> ●</span>
                  </MessagePartPrimitive.InProgress>
                </p>
              );
            case "reasoning":
              return (
                <details className="text-muted-foreground text-sm">
                  <summary>Reasoning</summary>
                  <p className="whitespace-pre-wrap">{part.text}</p>
                </details>
              );
            case "tool-call":
              return part.toolUI ?? <code>{part.toolName}</code>;
            case "image":
              return <MessagePartPrimitive.Image className="max-w-sm" />;
            case "file":
              return <p>{part.filename ?? part.mimeType}</p>;
            case "source":
              return part.sourceType === "url" ? (
                <a href={webUrl(part.url)}>{part.title ?? part.url}</a>
              ) : (
                <p>{part.title}</p>
              );
            default:
              return null;
          }
        }}
      </MessagePrimitive.Parts>

      <MessagePrimitive.Error>
        <ErrorPrimitive.Root className="text-destructive text-sm">
          <ErrorPrimitive.Message />
        </ErrorPrimitive.Root>
      </MessagePrimitive.Error>

      <div className="flex min-h-6 gap-3 text-xs">
        <BranchPicker />
        <ActionBarPrimitive.Root hideWhenRunning autohide="not-last">
          <ActionBarPrimitive.Copy className="mr-3">
            <AuiIf condition={(s) => s.message.isCopied}>Copied</AuiIf>
            <AuiIf condition={(s) => !s.message.isCopied}>Copy</AuiIf>
          </ActionBarPrimitive.Copy>
          <ActionBarPrimitive.Reload>Regenerate</ActionBarPrimitive.Reload>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2 empty:hidden">
        <MessagePrimitive.Attachments>
          {() => <Attachment />}
        </MessagePrimitive.Attachments>
      </div>
      <div className="bg-muted max-w-[80%] rounded-2xl px-4 py-2 empty:hidden">
        <MessagePrimitive.Parts />
      </div>
      <div className="flex min-h-6 gap-3 text-xs">
        <BranchPicker />
        <ActionBarPrimitive.Root hideWhenRunning autohide="not-last">
          <ActionBarPrimitive.Edit>Edit</ActionBarPrimitive.Edit>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
  );
}

function EditComposer() {
  return (
    <MessagePrimitive.Root>
      <ComposerPrimitive.Root className="rounded-2xl border p-2">
        <ComposerPrimitive.Input
          aria-label="Edit message"
          autoFocus
          className="w-full resize-none bg-transparent p-2 outline-none"
        />
        <div className="flex justify-end gap-3 text-sm">
          <ComposerPrimitive.Cancel>Cancel</ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send>Update</ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function BranchPicker() {
  return (
    <BranchPickerPrimitive.Root hideWhenSingleBranch className="flex gap-1">
      <BranchPickerPrimitive.Previous aria-label="Previous version">
        {"<"}
      </BranchPickerPrimitive.Previous>
      <span>
        <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      </span>
      <BranchPickerPrimitive.Next aria-label="Next version">
        {">"}
      </BranchPickerPrimitive.Next>
    </BranchPickerPrimitive.Root>
  );
}

function Attachment({ removable = false }: { removable?: boolean }) {
  return (
    <AttachmentPrimitive.Root className="flex gap-2 rounded-lg border px-2 py-1 text-xs">
      <AttachmentPrimitive.Name />
      {removable && (
        <AttachmentPrimitive.Remove aria-label="Remove attachment">
          x
        </AttachmentPrimitive.Remove>
      )}
    </AttachmentPrimitive.Root>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root>
      <ComposerPrimitive.AttachmentDropzone className="rounded-2xl border p-2 data-[dragging=true]:border-dashed">
        <div className="flex flex-wrap gap-2 empty:hidden">
          <ComposerPrimitive.Attachments>
            {() => <Attachment removable />}
          </ComposerPrimitive.Attachments>
        </div>
        <ComposerPrimitive.Input
          aria-label="Message"
          placeholder="Send a message..."
          rows={1}
          autoFocus
          className="max-h-40 w-full resize-none bg-transparent p-2 outline-none"
        />
        <div className="flex justify-end gap-3 text-sm">
          <AuiIf condition={(s) => s.thread.capabilities.attachments}>
            <ComposerPrimitive.AddAttachment className="mr-auto">
              Attach
            </ComposerPrimitive.AddAttachment>
          </AuiIf>
          <AuiIf condition={(s) => !s.composer.canCancel}>
            <ComposerPrimitive.Send>Send</ComposerPrimitive.Send>
          </AuiIf>
          <AuiIf condition={(s) => s.composer.canCancel}>
            <ComposerPrimitive.Cancel>Stop</ComposerPrimitive.Cancel>
          </AuiIf>
        </div>
      </ComposerPrimitive.AttachmentDropzone>
    </ComposerPrimitive.Root>
  );
}
```

Mount it under a runtime, in a container that has a height:

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { CustomThread } from "@/components/custom-thread";

export function Assistant() {
  const runtime = useChatRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-dvh">
        <CustomThread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

`useChatRuntime` talks to `/api/chat`; the route and the other runtimes are in [setup](../setup/SKILL.md). To render markdown, replace the `text` branch with `<MarkdownText />` from [markdown](../markdown/SKILL.md).

## Rules

**State comes from the nearest scope.** `AuiIf` and `useAuiState` take a selector over `s`:

| Scope | Available | Note |
| --- | --- | --- |
| `s.thread` | anywhere under the provider | `isEmpty`, `isRunning`, `capabilities`, `messages` |
| `s.composer` | anywhere under the provider | Inside a message it is that message's edit composer. Use `s.thread.composer` for the main one. |
| `s.message` | inside `ThreadPrimitive.Messages` | `role`, `status`, `isLast`, `branchCount`, `composer.isEditing` |
| `s.part` | inside `MessagePrimitive.Parts` or `GroupedParts` | narrow on `type` |
| `s.attachment`, `s.suggestion`, `s.queueItem` | inside their iterators | |

A component that can render in or out of a scope reads `s.optional.message`, which is `undefined` instead of throwing. Return primitives or stored references from a selector; one that builds an object or array fails with "Maximum update depth exceeded".

**Iterators take a render function.** `Messages`, `Attachments`, `Suggestions` and `Queue` call it once per item and set the scope, so the component you return needs no props. Return an element without props where you can: it is memoized, so a streaming token does not re-render the whole list.

**In a part renderer, `null` means "use the registered UI".** For a tool call or data part it renders the tool UI or data renderer registered for that name. Return `<></>` to show nothing.

**Buttons disable themselves; they do not hide.** `Reload`, `Edit`, `AddAttachment`, `Speak` and the others render disabled when the runtime cannot do it. Wrap them in `AuiIf` on `s.thread.capabilities` to remove them, or style `disabled:`.

**Swap Send and Stop on `s.composer.canCancel`, not on `s.thread.isRunning`.** `canCancel` is also true while a message is still uploading its attachments, and false when the runtime cannot cancel.

**Compose with `asChild` or `render`.** Both put the behavior on your own component, which must spread its props and forward its ref. See [styling](./references/styling.md).

## Gotchas

**The page scrolls instead of the thread, or new text runs off screen.** The viewport has no height limit. Give every ancestor a height (`h-dvh`, `h-full`, `min-h-0` in flex columns) and put `overflow-y-auto` on `ThreadPrimitive.Viewport`.

**`The current scope does not have a "message" property.`** An `ActionBarPrimitive`, `BranchPickerPrimitive` or `s.message` selector is outside `ThreadPrimitive.Messages`. Move it into the message, or read `s.optional.message`.

**A dropped or pasted file disappears.** The adapter rejected its type, and the primitives do not show that. Listen for `composer.attachmentAddError`, shown in [composer-input](./references/composer-input.md).

**The attach button never enables.** The runtime has no attachment adapter. `useChatRuntime` includes one; other runtimes need it configured ([runtime](../runtime/SKILL.md)).

**Copy and Edit vanish on older messages.** `autohide` unmounts the bar until the mouse enters the message, so it also cannot be reached with the keyboard. Drop `autohide` where that matters, and keep a `min-h-*` on the row so hovering does not shift the layout.

**Old code uses `.If`, `.Empty`, `components={{ UserMessage }}`, `submitOnEnter` or `autoSend`.** Those are deprecated; [update](../update/SKILL.md) maps them.

## References

- [thread](./references/thread.md): scroll behavior, turn anchoring, footer insets, custom scroll containers, earlier pages, interrupted runs, a floating chat.
- [messages](./references/messages.md): editing, branching, timing, stall detection, sending state, nested sub-agent conversations.
- [message](./references/message.md): part types, tool and data UI resolution, the `components` map, errors, text smoothing.
- [part-grouping](./references/part-grouping.md): collapsing reasoning and tool calls into a chain of thought.
- [composer](./references/composer.md): submit keys, send gating, the message queue, Resume, compact mode, driving the composer from code.
- [composer-input](./references/composer-input.md): attachments, quoting, dictation and voice controls, input history, headless inputs.
- [mentions](./references/mentions.md): `@` mentions, `/` commands, async sources, inline chips.
- [action-bar](./references/action-bar.md): copy, regenerate, feedback, speech, export, the overflow menu, hiding rules.
- [suggestions](./references/suggestions.md): welcome prompts and follow-ups.
- [styling](./references/styling.md): data attributes, `asChild` and `render`, Base UI, RTL, Shadow DOM, scrollbars, virtualization.

## Related skills

- [elements](../elements/SKILL.md): the styled components built from these primitives.
- [runtime](../runtime/SKILL.md): the state, adapters and runtimes that primitives read.
- [tools](../tools/SKILL.md): registering the tool UIs that arrive as `part.toolUI`.
- [thread-list](../thread-list/SKILL.md): `ThreadListPrimitive` and the sidebar.
