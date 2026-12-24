# Thread and viewport

`ThreadPrimitive.Root` marks one thread in the DOM, `Viewport` is the element that scrolls, `Messages` iterates the messages, and `ViewportFooter` holds the composer.

## Contents

- [Scroll behavior](#scroll-behavior)
- [Turn anchoring](#turn-anchoring)
- [Footer insets](#footer-insets)
- [Your own scroll container](#your-own-scroll-container)
- [Reading and driving the scroll position](#reading-and-driving-the-scroll-position)
- [Empty and loading states](#empty-and-loading-states)
- [Earlier messages](#earlier-messages)
- [Interrupted runs](#interrupted-runs)
- [Floating chat](#floating-chat)

## Scroll behavior

`Viewport` follows new content while the reader is at the bottom and stops following once they scroll up. Opening a disclosure inside a message (a closed `<details>`, or a control with `aria-expanded="false"` that opens no popup) pauses following, so an expanded tool card stays where the reader opened it. Scrolling back to the bottom, `ScrollToBottom`, a new run or a thread switch resumes it. For this to work, give your own collapsible triggers a correct `aria-expanded`.

| Prop | Default | Effect |
| --- | --- | --- |
| `turnAnchor` | `"bottom"` | `"top"` pins the new question to the top; see below |
| `autoScroll` | `true`, or `false` with `turnAnchor="top"` | Follow streaming content |
| `scrollToBottomOnRunStart` | `true` | Jump down when a run starts; ignored with `turnAnchor="top"` |
| `scrollToBottomOnInitialize` | `true` | Jump down when history first loads |
| `scrollToBottomOnThreadSwitch` | `true` | Jump down when another thread is selected |
| `topAnchorMessageClamp` | `{ tallerThan: "10em", visibleHeight: "6em" }` | How much of a tall question stays visible with `turnAnchor="top"` |

`turnAnchor` and `topAnchorMessageClamp` are read once, when the viewport mounts. Remount it with a `key` to change them.

## Turn anchoring

With `turnAnchor="top"`, sending a message scrolls that message to the top of the viewport and the answer streams into the space below it. The styled `Thread` element uses this mode. Nothing else is needed: `MessagePrimitive.Root` registers the question and the answer, and the viewport adds a spacer after the answer so there is room to scroll.

```tsx
import { ThreadPrimitive } from "@assistant-ui/react";

export function AnchoredViewport({ children }: { children: React.ReactNode }) {
  return (
    <ThreadPrimitive.Viewport
      turnAnchor="top"
      topAnchorMessageClamp={{ tallerThan: "12em", visibleHeight: "4em" }}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
    >
      {children}
    </ThreadPrimitive.Viewport>
  );
}
```

- The clamp accepts plain `px`, `em` and `rem` lengths. Anything else, such as `calc()`, turns the clamp off.
- Every message must render `MessagePrimitive.Root` and forward its ref, or the anchor has no element to measure.
- The spacer is an extra element after the last message, with the attribute `data-aui-top-anchor-reserve`. A `:last-child` rule meant for the last message no longer matches it.

## Footer insets

`ViewportFooter` measures its own height plus its top margin and reports it to the viewport, so content that only the footer covers still counts as "at the bottom". It does not position itself; add `sticky bottom-0`. Several footers add up. A composer placed outside the viewport, in normal flow below it, needs no footer.

## Your own scroll container

To make an element you own the scroller, provide the viewport context and attach the auto-scroll ref to that element. `ViewportProvider` alone only shares state; it does not scroll anything.

```tsx
import {
  ThreadPrimitive,
  useThreadViewportAutoScroll,
} from "@assistant-ui/react";

function Scroller({ children }: { children: React.ReactNode }) {
  const ref = useThreadViewportAutoScroll<HTMLDivElement>({
    autoScroll: true,
  });

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto">
      {children}
    </div>
  );
}

export function OwnScroller({ children }: { children: React.ReactNode }) {
  return (
    <ThreadPrimitive.ViewportProvider>
      <Scroller>{children}</Scroller>
    </ThreadPrimitive.ViewportProvider>
  );
}
```

Turn anchoring is a feature of `ThreadPrimitive.Viewport` and does not run here. If you only need a different element, prefer `<ThreadPrimitive.Viewport asChild>`.

## Reading and driving the scroll position

`useThreadViewport` reads the state, `useThreadViewportStore` gives a stable handle for event handlers. Both also work outside the viewport, anywhere under `AssistantRuntimeProvider`, because the inner viewport reports to an outer one.

```tsx
import { useThreadViewport, useThreadViewportStore } from "@assistant-ui/react";

export function NewMessagesPill() {
  const isAtBottom = useThreadViewport((s) => s.isAtBottom);
  const viewport = useThreadViewportStore();
  if (isAtBottom) return null;

  return (
    <button
      type="button"
      onClick={() => viewport.getState().scrollToBottom({ behavior: "smooth" })}
    >
      Jump to latest
    </button>
  );
}
```

`ThreadPrimitive.ScrollToBottom` is this button ready made. It stays mounted and is `disabled` at the bottom, so hide it with `disabled:invisible`, and takes a `behavior` prop. Scrolling to the bottom also focuses a `ComposerPrimitive.Input` that has `autoFocus`.

When content above the reader changes height during your own animation, `useScrollLock(ref, durationMs)` returns a function that holds the scroll position for that long. Call it just before you collapse the element.

## Empty and loading states

`s.thread.isEmpty` is `false` while history loads, so a welcome screen gated on it does not flash. Show a skeleton on `isLoading`:

```tsx
import { AuiIf } from "@assistant-ui/react";

export function ThreadIntro() {
  return (
    <>
      <AuiIf condition={(s) => s.thread.isEmpty}>
        <h1>What can I help with?</h1>
      </AuiIf>
      <AuiIf
        condition={(s) => s.thread.isLoading && s.thread.messages.length === 0}
      >
        <p role="status">Loading conversation</p>
      </AuiIf>
    </>
  );
}
```

## Earlier messages

A runtime that pages long threads sets `s.thread.hasEarlier`. `ThreadPrimitive.LoadEarlier` loads the page above, and the viewport keeps the visible messages in place when it arrives. The button is disabled when there is nothing earlier, and stays enabled while a page loads so it keeps keyboard focus.

```tsx
import { AuiIf, ThreadPrimitive } from "@assistant-ui/react";

export function LoadEarlier() {
  return (
    <AuiIf condition={(s) => s.thread.hasEarlier || s.thread.isLoadingEarlier}>
      <ThreadPrimitive.LoadEarlier className="self-center text-sm">
        <AuiIf condition={(s) => s.thread.isLoadingEarlier}>Loading</AuiIf>
        <AuiIf condition={(s) => !s.thread.isLoadingEarlier}>
          Load earlier messages
        </AuiIf>
      </ThreadPrimitive.LoadEarlier>
    </AuiIf>
  );
}
```

With an external store, the adapter supplies `hasEarlier` and `onLoadEarlier` ([runtime](../../runtime/SKILL.md)).

## Interrupted runs

`s.thread.runState` says where the answer to the last message stands: `"in-progress"` while it is being written, `"interrupted"` when another tab or session stopped before storing anything, otherwise `undefined`. Without Assistant Cloud it only ever reflects this tab's own run; Cloud also reports runs in other tabs and sessions.

`ThreadPrimitive.Resume` answers the trailing user message again without leaving an empty branch. Render it after the messages:

```tsx
import { AuiIf, ThreadPrimitive } from "@assistant-ui/react";

export function InterruptedNotice() {
  return (
    <AuiIf
      condition={(s) =>
        s.thread.runState === "interrupted" &&
        s.thread.messages.at(-1)?.role === "user"
      }
    >
      <div role="alert">
        This response was interrupted.{" "}
        <ThreadPrimitive.Resume>Resume</ThreadPrimitive.Resume>
      </div>
    </AuiIf>
  );
}
```

`ComposerPrimitive.Resume` is a different control: it reconnects to a run whose backend kept a checkpoint. See [composer](./composer.md#resume-an-interrupted-run).

## Floating chat

`AssistantModalPrimitive` is a Radix popover with chat defaults. Position the anchor; the panel aligns to it.

```tsx title="components/chat-widget.tsx"
"use client";

import { AssistantModalPrimitive } from "@assistant-ui/react";
import { CustomThread } from "@/components/custom-thread";

export function ChatWidget() {
  return (
    <AssistantModalPrimitive.Root>
      <AssistantModalPrimitive.Anchor className="fixed right-4 bottom-4">
        <AssistantModalPrimitive.Trigger className="rounded-full border px-4 py-2">
          Chat
        </AssistantModalPrimitive.Trigger>
      </AssistantModalPrimitive.Anchor>
      <AssistantModalPrimitive.Content
        sideOffset={12}
        className="bg-background h-[36rem] w-96 rounded-xl border"
      >
        <CustomThread />
      </AssistantModalPrimitive.Content>
    </AssistantModalPrimitive.Root>
  );
}
```

- Starting a run opens the panel. Pass `unstable_openOnRunStart={false}` to stop that.
- Clicking outside does not close it. The prop that changes this is spelled `dissmissOnInteractOutside`.
- Closing unmounts the thread UI but not the runtime, so the conversation and a running answer continue.
