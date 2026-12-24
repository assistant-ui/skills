# Runtime-connected elements

These files end in `.aui.tsx` (a few message renderers do not) and read the nearest `AssistantRuntimeProvider`. They need no data props. To change one, use a slot where it has one, otherwise edit your copy. State names below are what `useAuiState` selects, for example `useAuiState((s) => s.thread.isRunning)`.

- [Thread](#thread)
- [Thread list](#thread-list)
- [Modal and sidebar shells](#modal-and-sidebar-shells)
- [Message parts](#message-parts)
- [Composer parts](#composer-parts)
- [Tasks and subagents](#tasks-and-subagents)
- [Voice](#voice)
- [Conversation map](#conversation-map)
- [MCP connectors](#mcp-connectors)

## Thread

`thread` installs `thread.aui.tsx` with everything it renders: markdown, reasoning, tool calls, attachments, images, files and follow-up suggestions.

| Prop | Default | Meaning |
| --- | --- | --- |
| `components` | none | Slot overrides, listed below |
| `autoFocus` | `true` | Focus the composer on mount, run start, thread switch and scroll to bottom. Pass `false` when the chat is one part of a page |

### Slots

| Slot | Receives | Replaces |
| --- | --- | --- |
| `Welcome` | nothing | The greeting of a new chat. Prompt suggestions sit under the composer and stay |
| `AssistantMessage` | nothing | The whole assistant message, with its action bar, branch picker and error |
| `Indicator` | nothing | The pulsing dot of a running message whose last part is not text or reasoning, for example before the first token or after a tool call |
| `ToolFallback` | tool call props | Tool calls that have no registered UI |
| `ToolGroup` | `group`, `children` | The collapsible row around consecutive tool calls |
| `ReasoningGroup` | `group`, `children` | The panel around consecutive reasoning parts |
| `TaskGroup` | `group` | Nothing by default. Once set, it renders tool calls that carry a nested conversation |
| `ComposerExtra` | nothing | Nothing by default. Adds controls beside the attach button |

`group` has `indices`, `counts` (`running`, `complete`, `incomplete`, `requiresAction`), `status` and optional `timing`. Its type is exported as `ThreadGroupPart`.

```tsx title="components/chat.tsx"
"use client";

import type { PropsWithChildren } from "react";
import {
  Thread,
  type ThreadComponents,
  type ThreadGroupPart,
} from "@/components/assistant-ui/elements/thread.aui";
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from "@/components/assistant-ui/elements/tool-group.aui";
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";

function StepsGroup({
  group,
  children,
}: PropsWithChildren<{ group: ThreadGroupPart }>) {
  const waiting = group.counts.requiresAction > 0;
  return (
    <ToolGroupRoot variant="muted" defaultOpen={waiting}>
      <ToolGroupTrigger
        count={group.indices.length}
        active={group.status.type === "running"}
        label={`${group.indices.length} steps`}
      />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  );
}

const components: ThreadComponents = {
  Welcome: () => <h1 className="mb-6 px-2 text-2xl">What are we building?</h1>,
  Indicator: () => <ThinkingIndicator label="Working" />,
  ToolGroup: StepsGroup,
};

export function Chat() {
  return <Thread components={components} autoFocus={false} />;
}
```

- Define `components` at module scope or memoize it. A component created during render is a new type each time, so React remounts everything under it.
- `defaultOpen` is read once. The built-in group passes `open={open || group.counts.requiresAction > 0}` so that an approval arriving later opens the group; copy that pattern if your tools need approval.
- `AssistantMessage` turns off `Indicator`, `ToolFallback`, `ToolGroup`, `ReasoningGroup` and `TaskGroup`, because the built-in assistant message is what reads them.
- For the UI of one tool, set `render` on its toolkit entry. A registered UI wins over `ToolFallback`. See [toolkits](../../tools/references/toolkits.md).

The user message, edit composer, action bars, suggestions and composer layout have no slots. Edit them in your `thread.aui.tsx`. That is also where `--thread-max-width`, `--composer-bg`, `--composer-radius` and `--composer-padding` are set, as inline styles on the root, so a class from outside does not override them.

### What the composer button shows

One place in the composer holds Send, Resume or Stop:

| Button | Shown when |
| --- | --- |
| Stop | `s.composer.canCancel`: a run can be stopped or a send is still pending. During a voice session only for a pending send |
| Resume | `s.thread.canResume`, and the thread composer is empty |
| Send | Otherwise |

Typing anything while a run can be resumed turns Resume back into Send. Resume appears only if the runtime supports it; see [resumable streams](../../streaming/references/resumable.md). The microphone appears when `s.thread.capabilities.dictation` is true, and the thumbs when `s.thread.capabilities.feedback` is true, so both need an adapter on the runtime.

### Parts Thread does not render

`Thread` leaves out source parts, message quotes, response timing and the conversation map. Add them to your copy. In `AssistantMessage`, the switch over `part.type` is the place for a new kind of part:

```diff title="components/assistant-ui/elements/thread.aui.tsx"
+import { Sources } from "@/components/assistant-ui/elements/sources.aui";
@@
               case "data":
                 return part.dataRendererUI;
+              case "source":
+                return <Sources {...part} />;
```

With the AI SDK, the route must also pass `sendSources: true` to `toUIMessageStream`, because it is off by default.

## Thread list

`thread-list` installs `thread-list.aui.tsx`. `ThreadList` renders a new thread button, a search box, the threads grouped as Today, Yesterday and Earlier, and a collapsed "Archived (n)" section. It takes no props; compose the exported parts for another layout.

| Export | Reads or does |
| --- | --- |
| `ThreadListRoot`, `ThreadListNew` | Container and new thread button. `labelClassName` styles the button's label |
| `ThreadListSearch` | A controlled input: `value`, `onValueChange` |
| `ThreadListItems` | `s.threads.threadIds` filtered by `searchQuery`, with a skeleton while `s.threads.isLoading` |
| `ThreadListArchived` | `s.threads.archivedThreadIds`. Renders nothing when there are none |
| `ThreadListItem` | One row: title, running spinner, and a menu with Rename, Archive or Unarchive, and Delete |
| `useThreadListGroups(query)` | The filtered indices and date groups, for your own markup |

```tsx title="components/history.tsx"
"use client";

import { useState } from "react";
import {
  ThreadListItems,
  ThreadListNew,
  ThreadListRoot,
  ThreadListSearch,
} from "@/components/assistant-ui/elements/thread-list.aui";

export function History() {
  const [query, setQuery] = useState("");
  return (
    <ThreadListRoot className="w-64 p-2">
      <ThreadListSearch value={query} onValueChange={setQuery} />
      <ThreadListItems searchQuery={query} />
      <ThreadListNew className="mt-2">Start over</ThreadListNew>
    </ThreadListRoot>
  );
}
```

- This version has no archive section, because it leaves out `ThreadListArchived`. The modal does the same, so users of the modal cannot reach archived threads.
- Date groups need `lastMessageAt` on the threads. Without it on any thread the list is flat.
- Search matches titles of the loaded, unarchived threads in the browser. It does not query your backend, and the element has no "load more"; see [thread-list](../../thread-list/SKILL.md) for both.

## Modal and sidebar shells

| Item | Use | Notes |
| --- | --- | --- |
| `assistant-modal` | `<AssistantModal />` anywhere inside the provider | A floating button fixed to the bottom corner. Opens by itself whenever a run starts. Escape closes it and a click outside does not. The user can resize it, and the size is kept in `localStorage` |
| `assistant-sidebar` | `<AssistantSidebar>{page}</AssistantSidebar>` | Your page and a `Thread` in two resizable panels. Give the parent a height |
| `threadlist-sidebar` | `<ThreadListSidebar />` inside shadcn's `SidebarProvider` | shadcn's `Sidebar` around `ThreadList`. Replace the assistant-ui header link and GitHub footer in your copy |

None of them takes `components`. To use `Thread` slots in the modal or the sidebar, edit the `<Thread />` line in your copy.

```tsx title="app/chat/page.tsx"
"use client";

import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadListSidebar } from "@/components/assistant-ui/elements/threadlist-sidebar.aui";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";

export default function ChatPage() {
  return (
    <SidebarProvider>
      <div className="flex h-dvh w-full">
        <ThreadListSidebar />
        <SidebarInset>
          <SidebarTrigger />
          <div className="flex-1 overflow-hidden">
            <Thread />
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
```

## Message parts

`Thread` already uses the first five. Install one on its own only when you compose messages from [primitives](../../primitives/SKILL.md).

| Item | Export | Reads | Customize |
| --- | --- | --- | --- |
| `markdown-text` | `MarkdownText` | The current text part | `components`, `componentsByLanguage`, `imageOrigins`. A remote image waits for a click unless its origin is listed. See [markdown](../../markdown/SKILL.md) |
| `reasoning` | `Reasoning`, `ReasoningRoot`, `ReasoningTrigger`, `ReasoningContent`, `ReasoningText` | The current reasoning part | `variant` is `"outline"`, `"ghost"` or `"muted"`; the trigger takes `label`, `active` and `duration` in seconds |
| `tool-group` | `ToolGroupRoot`, `ToolGroupTrigger`, `ToolGroupContent` | Nothing; you pass `count` and `active` | `variant` as above, `label` on the trigger |
| `tool-fallback` | `ToolFallback` and its parts | The tool call's props | See below |
| `image`, `file` | `Image`, `File` | The part's props | An `image/*` file part is drawn as an image, audio and video files get a player |
| `sources` | `Sources`, `SourceIcon`, `duckDuckGoFaviconUrl` | One source part | The icon is the domain's first letter. For favicons, pass `faviconUrl={duckDuckGoFaviconUrl}` to `SourceIcon` in your copy. That tells the icon host which sites were cited |
| `directive-text` | `DirectiveText`, `createDirectiveText` | The current text part | Draws mentions such as `@file` as chips. Pass as `Text` to `MessagePrimitive.Parts` in the user message |
| `quote` | `QuoteBlock`, `SelectionToolbar`, `ComposerQuotePreview` | The message's quote, the browser selection, the composer's quote | See below |
| `message-timing` | `MessageTiming` | The message's recorded timing | Put it in the assistant action bar. Renders nothing until the reply has finished |

`Image` and `File` shadow browser globals, so alias them on import.

**Tool fallback.** `ToolFallback` shows the call's status, duration, arguments, result and error. It also draws approvals: Allow and Deny, a declared option list with an optional confirm step, a text answer, or a set of questions, and a receipt once settled. It opens itself while the call waits for the user. Reuse its parts in your own tool UI: `ToolFallback.Root`, `Trigger`, `Content`, `Args`, `Result`, `Error` and `Approval`.

```tsx title="components/deploy-tool-ui.tsx"
"use client";

import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

export const DeployToolUI: ToolCallMessagePartComponent<
  { service?: string },
  unknown
> = ({ args, status, approval, respondToApproval }) => (
  <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
    <p>Deploy {args.service ?? "service"} to production</p>
    {approval && (
      <ToolFallback.Approval
        status={status}
        approval={approval}
        respondToApproval={respondToApproval}
      />
    )}
  </div>
);
```

**Quote.** All three parts go into your `thread.aui.tsx`: `<SelectionToolbar />` as a child of `ThreadPrimitive.Root`, `<ComposerQuotePreview />` above the composer input, and this in the user message above its parts:

```tsx
import { MessagePrimitive } from "@assistant-ui/react";
import { QuoteBlock } from "@/components/assistant-ui/elements/quote.aui";

<MessagePrimitive.Quote>
  {(quote) => <QuoteBlock {...quote} />}
</MessagePrimitive.Quote>;
```

The quote is stored in message metadata, so the model sees it only if the route calls `injectQuoteContext(messages)` from `@assistant-ui/ai-sdk` before `convertToModelMessages`.

## Composer parts

| Item | Export | Reads | Notes |
| --- | --- | --- | --- |
| `attachment` | `ComposerAddAttachment`, `ComposerAttachments`, `UserMessageAttachments` | The composer's and message's attachments | In `Thread` already. The add button is always there, but it is disabled unless `s.thread.capabilities.attachments` is true. Add an attachment adapter, or remove the button from your copy |
| `follow-up-suggestions` | `ThreadFollowupSuggestions` | `s.thread.suggestions` while no run is active | In `Thread` already. Suggestions for a new chat come from the `Suggestions` config, not from here |
| `composer-trigger-popover` | `ComposerTriggerPopover` | The composer's text at the trigger character | Needs `ComposerPrimitive.TriggerPopoverRoot` around the composer, and exactly one of `directive` or `action`. See [mentions](../../primitives/references/mentions.md) |
| `model-selector` | `ModelSelector` | Writes to the model context | See below |
| `context-display` | `ContextDisplay.Ring`, `.Bar`, `.Text` | Token usage from the latest assistant message | See below |

**Model selector.** Put it in the `ComposerExtra` slot. It sends the choice as `config.modelName`, and the effort as `config.reasoningEffort` for models with `efforts`.

```tsx title="components/chat-with-models.tsx"
"use client";

import { ModelSelector } from "@/components/assistant-ui/elements/model-selector.aui";
import {
  Thread,
  type ThreadComponents,
} from "@/components/assistant-ui/elements/thread.aui";

const models = [
  { id: "fast", name: "Fast" },
  { id: "deep", name: "Deep", efforts: true },
];

const components: ThreadComponents = {
  ComposerExtra: () => (
    <ModelSelector models={models} defaultValue="fast" size="sm" />
  ),
};

export function ChatWithModels() {
  return <Thread components={components} />;
}
```

Nothing changes until your route reads `config` from the request body and maps `config.modelName` to a model. Map it through a list you allow; the value comes from the client.

**Context display.** It needs `modelContextWindow` and token usage in the message metadata. With the AI SDK, return it from the route and the display appears after the first reply:

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from "ai";

export async function POST(req: Request) {
  const { messages } = await req.json();
  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages),
    abortSignal: req.signal,
  });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      messageMetadata: ({ part }) =>
        part.type === "finish" ? { usage: part.totalUsage } : undefined,
    }),
  });
}
```

Pass `usage` yourself when you do not use the AI SDK.

## Tasks and subagents

A tool call whose part has nested `messages` is a task. `Thread` shows it as an ordinary tool call until you opt in:

```tsx title="components/agent-chat.tsx"
"use client";

import { TaskTray } from "@/components/assistant-ui/elements/agent-status.aui";
import { TaskGroup } from "@/components/assistant-ui/elements/task-card.aui";
import {
  Thread,
  type ThreadComponents,
} from "@/components/assistant-ui/elements/thread.aui";

const components: ThreadComponents = { TaskGroup };

export function AgentChat() {
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex justify-end p-2">
        <TaskTray />
      </header>
      <div className="min-h-0 flex-1">
        <Thread components={components} />
      </div>
    </div>
  );
}
```

- `task-card` exports `TaskGroup` (parallel tasks, four at a time) and `TaskCard`, which takes a tool call as `part`. A card shows state, elapsed time, the nested transcript, any pending approval and the result.
- `agent-status` exports `AgentStatus`, a pill that exists only while a task runs or waits, and `TaskTray`, which stays afterwards and lists every task. Both read `s.thread.tasks`.
- The label is the first string among the arguments `description`, `task`, `title`, `name`, `prompt`, `query` and `instructions`, then the tool name. The tag comes from `subagent_type`, `subagentType`, `agent` or `model`.
- A tool with a registered UI skips `TaskGroup`. Return `<TaskCard part={props} />` from its `render` to keep the card.

How runtimes produce nested messages is in [multi-agent](../../tools/references/multi-agent.md).

## Voice

Both items need a realtime voice adapter on the runtime, see [voice](../../runtime/references/voice.md). Check `s.thread.capabilities.voice` before showing them.

- `voice` exports `VoiceOrb`, which follows the session's state and volume, and `VoiceControl`, a bar with connect, mute and disconnect. The connect button is disabled while a text run is active.
- `voice-conversation` exports `VoiceConversation`, a call screen with orb, caption and the last two turns. It renders nothing unless a session is active, so it cannot start a call; pair it with `VoiceConnectButton` from `voice`.

Spoken turns stay in the thread as messages, and `Thread` draws them as compact voice rows.

## Conversation map

`conversation-map` exports `ConversationMapAui`, a rail with one tick per turn that previews and scrolls to it. Put it in your `thread.aui.tsx` as the first child of `ThreadPrimitive.Viewport`, since it reads that viewport and sticks to its top:

```tsx
import { ThreadPrimitive } from "@assistant-ui/react";
import { ConversationMapAui } from "@/components/assistant-ui/elements/conversation-map.aui";

<ThreadPrimitive.Viewport className="relative overflow-y-auto">
  <ConversationMapAui side="left" className="max-sm:hidden" />
  {messagesAndComposer}
</ThreadPrimitive.Viewport>;
```

## MCP connectors

`mcp-config` exports `McpConfigDialog`, a dialog where users connect MCP servers. It needs the `mcp` scope from `McpManagerResource` in `@assistant-ui/react-mcp`. Pass an element as `children` to use your own trigger. Setup is in [react-mcp](../../react-mcp/SKILL.md).
