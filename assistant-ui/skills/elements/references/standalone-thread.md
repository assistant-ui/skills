# Composer, voice and app elements

Props-driven elements for input, voice, navigation and the screens around a chat. Shared rules are in [standalone-elements.md](./standalone-elements.md).

None of these talk to a runtime. For a working chat use `thread`, `thread-list`, `assistant-modal` or `voice` from [aui-elements.md](./aui-elements.md), and to change how the working composer looks edit your copy of `thread.aui.tsx`.

Contents: [Composer](#composer), [Models and context](#models-and-context), [Voice](#voice), [Chat screens](#chat-screens), [History and search](#history-and-search), [App chrome](#app-chrome)

## Composer

### `elements-composer`

A set of parts to compose. Every part keeps its state in your code.

```tsx
import {
  Composer,
  ComposerActions,
  ComposerAttachButton,
  ComposerBar,
  ComposerInput,
  ComposerSend,
  ComposerToolbar,
} from "@/components/assistant-ui/elements/composer";
import { useState } from "react";

export function DraftComposer({ onSend }: { onSend: (text: string) => void }) {
  const [draft, setDraft] = useState("");
  const send = () => {
    if (!draft.trim()) return;
    onSend(draft);
    setDraft("");
  };

  return (
    <Composer>
      <ComposerBar>
        <ComposerInput
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onSubmit={send}
          placeholder="Ask anything"
          aria-label="Message"
        />
        <ComposerToolbar>
          <ComposerAttachButton onClick={() => {}} />
          <ComposerActions>
            <ComposerSend streaming={false} idle={!draft} onClick={send} />
          </ComposerActions>
        </ComposerToolbar>
      </ComposerBar>
    </Composer>
  );
}
```

| Parts | What to know |
| --- | --- |
| `ComposerInput` | A single-line `<input>`. `onSubmit` fires on Enter, also with modifiers, but not during IME input |
| `ComposerMenu`, `ComposerCommandItem`, `ComposerPersonItem`, `ComposerModelItem` | `open` only shows the menu. Filter with `useSlashMatches(value, commands)` and `useMentionMatches(value, people)`, and insert with `applyMention(value, name)`. Mention names match word characters only |
| `ComposerAttachments`, `ComposerAttachmentChip` | `attachment` is `{ name, meta, state, progress?, kind? }` with `state` `"uploading"`, `"done"` or `"error"` |
| `ComposerModelTrigger` | Takes `model` and `open`; it does not open anything itself |
| `ComposerContext` | `usage` is `{ system, tools, messages, total }` counted in thousands of tokens |
| `ComposerVoice`, `ComposerVoiceButton` | `seconds` is printed as `0:SS`, so format longer recordings yourself |

### `elements-mobile-composer`

```tsx
import { MobileComposer } from "@/components/assistant-ui/elements/mobile-composer";

<MobileComposer
  value={value}
  keyboardOpen={keyboardOpen}
  running={running}
  actions={["Summarize", "Translate"]}
  onAction={runAction}
  onAttach={attach}
  onValueChange={setValue}
  onSend={send}
  onStop={stop}
  onFocus={() => setKeyboardOpen(true)}
/>;
```

### `elements-draft-restore`

```tsx
import { DraftRestore } from "@/components/assistant-ui/elements/draft-restore";

<DraftRestore
  draft="Compare the two plans"
  savedAt="yesterday"
  onRestore={restoreDraft}
  onDiscard={discardDraft}
/>;
```

### `elements-prompt-library`

```tsx
import { PromptLibrary } from "@/components/assistant-ui/elements/prompt-library";

<PromptLibrary
  prompts={[
    {
      id: "p1",
      name: "Release notes",
      body: "Write release notes for {{version}}.",
      variables: ["version"],
    },
  ]}
  query={query}
  selectedId={selectedId}
  onQueryChange={setQuery}
  onSelect={setSelectedId}
  onInsert={insertPrompt}
/>;
```

It filters by `name`. With `onSelect`, a click previews and Enter or a double click inserts; without it, one click inserts. `variables` are listed, not filled in.

## Models and context

### `elements-model-selector`

```tsx
import {
  ModelSelectorContent,
  ModelSelectorRoot,
  ModelSelectorTrigger,
} from "@/components/assistant-ui/elements/model-selector";

<ModelSelectorRoot
  models={[
    { id: "fast", name: "Fast" },
    { id: "deep", name: "Deep", efforts: true },
  ]}
  value={model}
  onValueChange={setModel}
>
  <ModelSelectorTrigger size="sm" />
  <ModelSelectorContent searchable />
</ModelSelectorRoot>;
```

A dropdown for use outside a thread. The `model-selector` item adds a ready `ModelSelector` that sends the choice to your backend.

### `elements-model-picker`

```tsx
import { ModelPicker } from "@/components/assistant-ui/elements/model-picker";

<ModelPicker
  models={[
    {
      id: "fast",
      name: "Fast",
      family: "Acme",
      context: "200k",
      price: "$",
      capabilities: ["vision", "tools"],
    },
  ]}
  selectedId={model}
  onSelect={setModel}
/>;
```

An inline list grouped by `family`, for a settings page.

### `elements-context-display`

```tsx
import { ContextDisplayRing } from "@/components/assistant-ui/elements/context-display";

<ContextDisplayRing
  modelContextWindow={128000}
  usage={{ totalTokens: 48200, inputTokens: 46000, outputTokens: 2200 }}
/>;
```

`ContextDisplayBar` and `ContextDisplayText` take the same props. Counts are plain tokens. Change `resetKey` when the conversation changes.

### `elements-context-breakdown`

```tsx
import { ContextBreakdown } from "@/components/assistant-ui/elements/context-breakdown";

<ContextBreakdown
  segments={[
    { label: "System", tokens: 3200, tint: "bg-blue-500" },
    { label: "Files", tokens: 41000, tint: "bg-emerald-500" },
  ]}
  limit={128000}
/>;
```

`tint` is a Tailwind background class, so write it as a full literal that Tailwind can find.

## Voice

### `elements-voice`

```tsx
import { VoiceOrb } from "@/components/assistant-ui/elements/voice";

<VoiceOrb state="listening" volume={0.4} variant="blue" />;
```

`state` is `"idle"`, `"connecting"`, `"listening"`, `"speaking"` or `"muted"`. `variant` is `"default"`, `"blue"`, `"violet"` or `"emerald"`.

### `elements-voice-conversation`

```tsx
import { VoiceConversation } from "@/components/assistant-ui/elements/voice-conversation";

<VoiceConversation
  mode="speaking"
  amplitude={amplitude}
  transcript={turns.slice(-2)}
  muted={muted}
  onToggleMute={toggleMute}
  onEnd={endCall}
/>;
```

The transcript does not scroll, so pass only the last turns, each `{ id, role, text }`.

### `elements-read-aloud`

```tsx
import { ReadAloud } from "@/components/assistant-ui/elements/read-aloud";

<ReadAloud
  words={words}
  spokenIndex={spokenIndex}
  playing={playing}
  rate={1.25}
  elapsed="0:12"
  duration="1:40"
  onToggle={togglePlayback}
  onRateChange={nextRate}
/>;
```

It plays no audio. `onRateChange` has no argument; pick the next rate yourself.

## Chat screens

### `elements-chat-panel`

```tsx
import {
  ChatPanel,
  ChatPanelAssistantMessage,
  ChatPanelComposer,
  ChatPanelMessages,
  ChatPanelUserMessage,
} from "@/components/assistant-ui/elements/chat-panel";

<ChatPanel>
  <ChatPanelMessages>
    <ChatPanelUserMessage>Where is my order?</ChatPanelUserMessage>
    <ChatPanelAssistantMessage>It ships today.</ChatPanelAssistantMessage>
  </ChatPanelMessages>
  <ChatPanelComposer placeholder="Reply" />
</ChatPanel>;
```

A picture of a chat for landing pages and mocks. `ChatPanelComposer` shows its placeholder and a send button, and has no text field.

### `elements-empty-state`

```tsx
import {
  EmptyState,
  EmptyStateComposer,
  EmptyStateGreeting,
  EmptyStateSuggestion,
  EmptyStateSuggestions,
} from "@/components/assistant-ui/elements/empty-state";

<EmptyState>
  <EmptyStateGreeting>What should we build?</EmptyStateGreeting>
  <EmptyStateSuggestions>
    <EmptyStateSuggestion index={0} onClick={() => send("Plan a sprint")}>
      Plan a sprint
    </EmptyStateSuggestion>
  </EmptyStateSuggestions>
  <EmptyStateComposer placeholder="Ask anything" onSend={openChat} />
</EmptyState>;
```

`index` staggers the entrance. `EmptyStateComposer` is a placeholder line with a send button, not a text field. In a real thread, set the `Welcome` slot of `Thread` instead.

### `elements-scroll-anchor`

```tsx
import { ScrollAnchor } from "@/components/assistant-ui/elements/scroll-anchor";

<ScrollAnchor
  messages={[
    { role: "user", text: "Summarize the thread" },
    { role: "assistant", text: "Three people agreed." },
  ]}
/>;
```

A scripted demo that adds `messages` on its own timer and scrolls itself. Real scrolling behavior is `ThreadPrimitive.Viewport` and `ThreadPrimitive.ScrollToBottom`, which `Thread` includes; see [primitives](../../primitives/SKILL.md).

### `elements-canvas-split`

```tsx
import {
  CanvasSplit,
  CanvasSplitBody,
  CanvasSplitDocument,
  CanvasSplitHeader,
  CanvasSplitLine,
  CanvasSplitMessage,
  CanvasSplitThread,
} from "@/components/assistant-ui/elements/canvas-split";

<CanvasSplit>
  <CanvasSplitThread>
    <CanvasSplitMessage speaker="user">Draft the memo</CanvasSplitMessage>
  </CanvasSplitThread>
  <CanvasSplitDocument>
    <CanvasSplitHeader title="Memo" version={2} saved onClose={closeCanvas} />
    <CanvasSplitBody writing={writing}>
      <CanvasSplitLine heading>Goal</CanvasSplitLine>
      <CanvasSplitLine>Ship by Friday.</CanvasSplitLine>
    </CanvasSplitBody>
  </CanvasSplitDocument>
</CanvasSplit>;
```

### `elements-connection-state`

```tsx
import { ConnectionState } from "@/components/assistant-ui/elements/connection-state";

<ConnectionState phase="reconnecting" attempt={2} onRetry={reconnect} />;
```

`phase="online"` renders nothing, so you can leave it mounted. The other phases are `"dropped"`, `"reconnecting"` and `"resumed"`.

### `elements-shared-conversation`

```tsx
import { SharedConversation } from "@/components/assistant-ui/elements/shared-conversation";

<SharedConversation
  title="Trip to Lisbon"
  sharedBy="Ana"
  sharedAt="2 days ago"
  turns={[{ id: "1", role: "user", text: "Three days in Lisbon?" }]}
  onContinue={continueCopy}
/>;
```

## History and search

### `elements-thread-list`

```tsx
import { ThreadList } from "@/components/assistant-ui/elements/thread-list";

<ThreadList
  threads={[{ id: "1", title: "Lisbon", time: "2h", unread: true }]}
  activeIndex={0}
  onActiveIndexChange={openAt}
  onRename={renameAt}
  onDelete={deleteAt}
/>;
```

Selection and callbacks use the row index, not the id.

### `elements-thread-search`

```tsx
import { ThreadSearch } from "@/components/assistant-ui/elements/thread-search";

<ThreadSearch
  threads={[
    {
      id: "1",
      title: "Lisbon",
      group: "This week",
      preview: "Three days",
      pinned: true,
    },
  ]}
  query={query}
  activeId={activeId}
  onQueryChange={setQuery}
  onActiveChange={setActiveId}
  onSelect={openThread}
/>;
```

`activeId` is the highlighted row, not the open thread. TypeScript requires `onActiveChange` whenever you pass `onSelect`.

### `elements-conversation-search`

```tsx
import { ConversationSearch } from "@/components/assistant-ui/elements/conversation-search";

<ConversationSearch
  query={query}
  hits={[
    {
      id: "h1",
      before: "the ",
      match: "refund",
      after: " window",
      position: 32,
    },
  ]}
  activeIndex={0}
  onQueryChange={setQuery}
  onStep={(delta) => step(delta)}
/>;
```

You compute the hits. `position` is the hit's place in the thread from 0 to 100.

### `elements-conversation-map`

```tsx
import { ConversationMap } from "@/components/assistant-ui/elements/conversation-map";

<ConversationMap
  entries={[{ id: "1", title: "Where is my order?", preview: "It ships" }]}
  activeId="1"
  onSelect={scrollToTurn}
/>;
```

The `conversation-map` item computes the entries and the scrolling from a thread. This item uses `@base-ui/react` in both flavors.

## App chrome

### `elements-launcher-bubble`

```tsx
import { LauncherBubble } from "@/components/assistant-ui/elements/launcher-bubble";

<LauncherBubble
  open={isOpen}
  unread={2}
  greeting="Hi, how can we help?"
  prompts={["Track an order"]}
  onToggle={() => setIsOpen(!isOpen)}
  onPick={startWith}
  onStart={startChat}
/>;
```

It opens a panel of prompts, not a chat. For a floating chat use `assistant-modal`.

### `elements-command-palette`

```tsx
import { CommandPalette } from "@/components/assistant-ui/elements/command-palette";

<CommandPalette
  commands={[
    { id: "new", label: "New thread", group: "Threads", keys: ["⌘", "N"] },
  ]}
  query={query}
  activeId={activeId}
  onQueryChange={setQuery}
  onActiveChange={setActiveId}
  onRun={runCommand}
/>;
```

It is the panel only: put it in your own dialog and bind the shortcut yourself. `keys` are labels.

### `elements-settings-panel`

```tsx
import { SettingsPanel } from "@/components/assistant-ui/elements/settings-panel";

<SettingsPanel
  model={model}
  models={["Fast", "Large"]}
  systemPrompt={systemPrompt}
  temperature={0.7}
  toggles={[
    { key: "web", label: "Web search", detail: "Allow browsing", on: true },
  ]}
  onModelChange={setModel}
  onSystemPromptChange={setSystemPrompt}
  onTemperatureChange={setTemperature}
  onToggle={toggleSetting}
/>;
```

The temperature slider runs from 0 to 2.

### `elements-onboarding`

```tsx
import { Onboarding } from "@/components/assistant-ui/elements/onboarding";

<Onboarding
  steps={[
    {
      title: "Ask in plain words",
      body: "No special syntax.",
      example: "Which orders are late?",
    },
  ]}
  index={index}
  onNext={next}
  onSkip={skip}
/>;
```

`onNext` also fires on the last step, where the button reads "Start".
