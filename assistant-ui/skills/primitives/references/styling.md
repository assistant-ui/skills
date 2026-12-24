# Styling and layout integration

Primitives render plain elements without classes and take `className` and `style`. They work with Tailwind, CSS modules or plain CSS. For theming the styled components, see [elements](../../elements/SKILL.md).

## Contents

- [Your own components: asChild and render](#your-own-components-aschild-and-render)
- [Data attributes](#data-attributes)
- [States without an attribute](#states-without-an-attribute)
- [Base UI projects](#base-ui-projects)
- [Right-to-left](#right-to-left)
- [Shadow DOM](#shadow-dom)
- [Scrollbars](#scrollbars)
- [Virtualization](#virtualization)

## Your own components: asChild and render

Both forms put a primitive's behavior on your element. Use the one that matches the project: `asChild` in Radix style, `render` in Base UI style. They work the same on every primitive that renders an element.

```tsx
import { ComposerPrimitive } from "@assistant-ui/react";
import { Button } from "@/components/ui/button";

export function SendButtons() {
  return (
    <>
      <ComposerPrimitive.Send asChild>
        <Button size="sm">Send</Button>
      </ComposerPrimitive.Send>

      <ComposerPrimitive.Send render={<Button size="sm" />}>
        Send
      </ComposerPrimitive.Send>
    </>
  );
}
```

- The component must spread the props it receives and pass the ref on. Otherwise clicks, `disabled`, hover tracking or scrolling silently stop working.
- Give it exactly one element. A fragment or two children fails.
- Your click handler runs first, and `event.preventDefault()` in it skips the primitive's action.
- `BranchPickerPrimitive.Number` and `Count` and `AttachmentPrimitive.Name` render bare text, so they take neither prop nor `className`.

## Data attributes

| Attribute | On | Set when |
| --- | --- | --- |
| `data-status` = `running`, `complete`, `incomplete` | `MessagePartPrimitive.Text`, `MarkdownTextPrimitive` | Always; `running` until the reveal catches up |
| `data-copied` | `ActionBarPrimitive.Copy` | For three seconds after a copy |
| `data-submitted` | `FeedbackPositive`, `FeedbackNegative` | That feedback was given |
| `data-floating` | `ActionBarPrimitive.Root` | Revealed by hover, with `autohideFloat` |
| `data-dragging` | `ComposerPrimitive.AttachmentDropzone` | A file is over it and can be attached |
| `data-compact` | `ComposerPrimitive.Root` with `compact` | The draft fits on one line |
| `data-highlighted` | `TriggerPopoverItem`, `TriggerPopoverCategoryItem` | The active row |
| `data-active` | `ThreadListItemPrimitive.Root`, `ThreadListPrimitive.New` | The open thread |
| `data-run-state` = `stale`, `in-progress` | `ErrorPrimitive.Root` | The reply's run belongs to another session |
| `data-state` = `open`, `closed` | `ActionBarMorePrimitive`, `AssistantModalPrimitive` triggers and content | From Radix |
| `data-message-id` | `MessagePrimitive.Root` | Always |

Buttons also carry the real `disabled` attribute. Match the flags by presence, as in `data-copied:` or `[data-copied]`, because some of them have the value `"true"` and others are empty.

Hooks for tests and your own DOM code: `data-aui-thread-root` on `ThreadPrimitive.Root`, and `data-aui-composer-type` (`thread` or `edit`) on `ComposerPrimitive.Root`.

## States without an attribute

There is no attribute for the role, the last message or the branch. Read the state and set your own:

```tsx
import { MessagePrimitive, useAuiState } from "@assistant-ui/react";

export function StyledMessage() {
  const role = useAuiState((s) => s.message.role);
  const isLast = useAuiState((s) => s.message.isLast);

  return (
    <MessagePrimitive.Root
      data-role={role}
      data-last={isLast || undefined}
      className="data-last:mb-8 data-[role=user]:ms-auto"
    >
      <MessagePrimitive.Parts />
    </MessagePrimitive.Root>
  );
}
```

## Base UI projects

`@assistant-ui/react` behaves the same in Radix and Base UI projects. Its own popups (`ActionBarMorePrimitive`, `AssistantModalPrimitive`, `ThreadListItemMorePrimitive`) are Radix in both. Their open state is therefore `data-state="open"`, not Base UI's `data-open`.

Styled elements come in both flavors. The registry picks one from the `style` in `components.json` when the registry URL has a `{style}` slot; names that start with `base-` get Base UI:

```json title="components.json"
{
  "registries": {
    "@assistant-ui": "https://r.assistant-ui.com/styles/{style}/{name}.json"
  }
}
```

## Right-to-left

1. Set `dir="rtl"` on `<html>`.
2. Use logical classes in your own markup: `ms-*`, `pe-*`, `text-start`, `end-*`. The installed elements already do.
3. Add `npx shadcn@latest add @assistant-ui/direction` and wrap the app in its `DirectionProvider`, so popups place themselves correctly.

In a Base UI project that provider informs Base UI only, while the menus inside the primitives are Radix. Install `radix-ui` and add its provider for them:

```tsx title="app/providers.tsx"
"use client";

import { Direction } from "radix-ui";
import { DirectionProvider } from "@/components/ui/direction";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <DirectionProvider dir="rtl">
      <Direction.DirectionProvider dir="rtl">
        {children}
      </Direction.DirectionProvider>
    </DirectionProvider>
  );
}
```

## Shadow DOM

In a browser extension or an embedded widget, styles live inside the shadow root, but popups portal to `document.body` and lose them.

| Popup | How to keep it inside |
| --- | --- |
| `ActionBarMorePrimitive.Content`, `AssistantModalPrimitive.Content` | `portalProps={{ container }}` |
| `SelectionToolbarPrimitive.Root` | Not possible; it always portals to `document.body`. Leave it out |
| Installed elements | `PortalContainerContext`, below |

Radix popups that manage focus (menus, popovers, dialogs) misbehave when portaled into a shadow root: Radix looks at `document.activeElement`, which is the shadow host, so arrow keys and Tab go wrong. Tooltips and hover cards are fine. If menus must live inside the root, build them with Base UI.

For installed elements, provide a container once:

```bash
npx shadcn@latest add @assistant-ui/elements-portal-container
```

```tsx title="components/shadow-portals.tsx"
"use client";

import { useState, type ReactNode } from "react";
import { PortalContainerContext } from "@/components/assistant-ui/utils/portal-container";

export function ShadowPortals({ children }: { children: ReactNode }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  return (
    <>
      <div ref={setContainer} />
      <PortalContainerContext.Provider value={container}>
        {children}
      </PortalContainerContext.Provider>
    </>
  );
}
```

Only elements that render their own portal read it. Popups from `components/ui`, such as the tooltip, need the container passed to their `Portal` in that file. The [guide](https://www.assistant-ui.com/docs/guides/shadow-dom) lists which.

## Scrollbars

Style the native scrollbar first; it needs no component:

```css
.thread-viewport {
  scrollbar-width: thin;
  scrollbar-color: var(--border) transparent;
}
```

For an overlay scrollbar, merge the viewport into a Radix scroll area. The thread's viewport must be the element that scrolls, so use `asChild` rather than nesting it:

```tsx title="components/scroll-area-thread.tsx"
"use client";

import { ThreadPrimitive } from "@assistant-ui/react";
import { ScrollArea } from "radix-ui";
import { ScrollBar } from "@/components/ui/scroll-area";

export function ScrollAreaThread({ children }: { children: React.ReactNode }) {
  return (
    <ScrollArea.Root asChild>
      <ThreadPrimitive.Root className="flex h-full flex-col">
        <ScrollArea.Viewport asChild className="thread-viewport">
          <ThreadPrimitive.Viewport className="min-h-0 flex-1">
            {children}
          </ThreadPrimitive.Viewport>
        </ScrollArea.Viewport>
        <ScrollBar />
      </ThreadPrimitive.Root>
    </ScrollArea.Root>
  );
}
```

Radix wraps the viewport's children in an extra element with an inline `display: table`, so a `flex` layout on the viewport no longer reaches the messages. Restore it on that wrapper:

```css
.thread-viewport > [role="presentation"] {
  display: flex !important;
  flex-direction: column;
  min-height: 100%;
}
```

## Virtualization

First try the cheap fix: `content-visibility: auto` with `contain-intrinsic-size: auto 200px` on each message. The browser then skips layout and paint for messages off screen, and the styled `Thread` does this already. Virtualize only when React itself is the cost, with hundreds of messages or answers with hundreds of tool calls.

Virtualize rows, not messages, because one agent answer can be taller than ten screens. `createThreadRowsSelector` flattens the thread into rows and `ThreadPrimitive.Row` renders one. This component uses `@tanstack/react-virtual`:

```tsx title="components/virtualized-messages.tsx"
"use client";

import {
  createThreadRowsSelector,
  groupPartByType,
  ThreadPrimitive,
  useAuiState,
} from "@assistant-ui/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

const selectRows = createThreadRowsSelector({
  groupBy: groupPartByType({ reasoning: ["group-reasoning"] }),
});

const renderRow: ComponentProps<typeof ThreadPrimitive.Row>["children"] = (
  info,
) => {
  if (info.type === "message") {
    if (info.message.composer.isEditing) return <EditComposer />;
    return info.message.role === "user" ? <UserMessage /> : null;
  }
  if (info.type === "turn-end") return <AssistantActionBar />;

  const { part } = info;
  switch (part.type) {
    case "group-reasoning":
      return (
        <details>
          <summary>Reasoning</summary>
          {info.children}
        </details>
      );
    case "reasoning":
      return <p>{part.text}</p>;
    case "text":
      return <MarkdownText />;
    case "tool-call":
      return part.toolUI ?? <code>{part.toolName}</code>;
    default:
      return null;
  }
};

export function VirtualizedMessages() {
  const rows = useAuiState(selectRows);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getItemKey: (index) => rows[index]!.key,
    estimateSize: () => 80,
    getScrollElement: () => scroller.current,
    overscan: 4,
    // While following, ignore the small corrections made as rows are measured.
    scrollToFn: (offset, { adjustments = 0, behavior }, instance) => {
      const element = instance.scrollElement;
      if (!element) return;
      const top = offset + adjustments;
      const max = element.scrollHeight - element.clientHeight;
      if (isFollowing.current && max - element.scrollTop <= 4 && top < max)
        return;
      element.scrollTo({ top, ...(behavior && { behavior }) });
    },
  });

  const jumpToBottom = useCallback(() => {
    isFollowing.current = true;
    if (rows.length > 0)
      virtualizer.scrollToIndex(rows.length - 1, { align: "end" });
    requestAnimationFrame(() => {
      const element = scroller.current;
      if (element && isFollowing.current)
        element.scrollTop = element.scrollHeight;
    });
  }, [rows.length, virtualizer]);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !content.current) return;

    const stopFollowing = () => {
      isFollowing.current = false;
    };
    let last = { top: element.scrollTop, height: element.scrollHeight };
    const onScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = element;
      if (scrollHeight - scrollTop - clientHeight <= 4)
        isFollowing.current = true;
      else if (scrollTop < last.top && scrollHeight === last.height)
        stopFollowing();
      last = { top: scrollTop, height: scrollHeight };
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) stopFollowing();
    };
    const observer = new ResizeObserver(() => {
      if (isFollowing.current) element.scrollTop = element.scrollHeight;
    });

    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("touchmove", stopFollowing, { passive: true });
    observer.observe(content.current);
    return () => {
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchmove", stopFollowing);
      observer.disconnect();
    };
  }, []);

  const wasRunning = useRef(false);
  const hasJumped = useRef(false);
  useLayoutEffect(() => {
    const started = isRunning && !wasRunning.current;
    const loaded = rows.length > 0 && !hasJumped.current;
    wasRunning.current = isRunning;
    if (loaded) hasJumped.current = true;
    if (started || loaded) jumpToBottom();
  }, [isRunning, rows.length, jumpToBottom]);

  const items = virtualizer.getVirtualItems();
  const paddingTop = items[0]?.start ?? 0;
  const paddingBottom = Math.max(
    0,
    virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0),
  );

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div ref={content}>
        <div style={{ paddingTop, paddingBottom }}>
          {items.map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="py-2"
            >
              <ThreadPrimitive.Row row={rows[item.index]!}>
                {renderRow}
              </ThreadPrimitive.Row>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
```

Put it where `ThreadPrimitive.Viewport` would be, inside `ThreadPrimitive.Root`, with the composer below it.

- It replaces `ThreadPrimitive.Viewport`. Do not combine them: the built-in scrolling expects every message to be mounted, and the two would fight over the position. `ScrollToBottom`, turn anchoring and footer insets do not work here.
- Create the selector once per list, at module level or with `useState`, and keep `renderRow` stable.
- A `message` row is a user or system message, or any message being edited. A `part` row is one part or one group of an answer; `null` falls back to the registered tool or data UI. A `turn-end` row follows each answered turn and has `startedAt` and `completedAt`, for a "worked for 12s" line.
- The `turn-end` row appears as soon as the run starts, before any part of the answer. Show the waiting indicator there, or below the list while `s.thread.isRunning` is true.
- Space the rows with padding. A margin on a row is not measured and shifts the scroll position.
- Rows of one answer do not share a `MessagePrimitive.Root`. Wrap a row in one where you need quoting or hover.
