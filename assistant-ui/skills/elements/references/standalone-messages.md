# Message and reasoning elements

Props-driven elements for a turn in a conversation. The rules that apply to every entry (reveal counts, `cycle`, missing callbacks, install command) are in [standalone-elements.md](./standalone-elements.md).

If the conversation comes from an assistant-ui runtime, `Thread` already draws bubbles, actions, branches, errors, editing and suggestions. Use these for a transcript you hold yourself, or for a piece `Thread` does not have.

Contents: [Waiting and reasoning](#waiting-and-reasoning), [Turns](#turns), [Actions on a turn](#actions-on-a-turn), [Interrupted and refused turns](#interrupted-and-refused-turns)

## Waiting and reasoning

### `elements-loading-state`

```tsx
import { GenerationLoader } from "@/components/assistant-ui/elements/loading-state";

<GenerationLoader label="Generating" tick={tick} />;
```

`tick` moves the lit band one step. The component has no timer, so increment it yourself, about every 120 ms. `variant` is `"dots"`, `"squares"` or `"rounded"`.

### `elements-thinking-indicator`

```tsx
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";

<ThinkingIndicator label="Reading the schema" elapsed="12s" />;
```

`elapsed` is a finished string. Changing `label` replays the fade.

### `elements-typing-indicator`

```tsx
import { TypingIndicator } from "@/components/assistant-ui/elements/typing-indicator";

<TypingIndicator variant="bare" />;
```

The default variant is `"bubble"`.

### `elements-reasoning`

```tsx
import {
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/assistant-ui/elements/reasoning";

<ReasoningRoot streaming={streaming}>
  <ReasoningTrigger active={streaming} duration={8} />
  <ReasoningContent>
    <ReasoningText>{text}</ReasoningText>
  </ReasoningContent>
</ReasoningRoot>;
```

While `streaming` is true the panel stays open and follows the newest text, then it returns to `defaultOpen`. The first click by the user takes over for good. `duration` is in whole seconds and `label` defaults to `"Reasoning"`.

### `elements-reasoning-panel`

```tsx
import { ReasoningPanel } from "@/components/assistant-ui/elements/reasoning-panel";

<ReasoningPanel
  steps={[{ title: "Compare options", body: "Both fit the budget." }]}
  visibleSteps={1}
  streaming={false}
  open={isOpen}
  onOpenChange={setIsOpen}
  restingLabel="Thought for 8s"
/>;
```

For reasoning that arrives as titled steps. For one block of text use `elements-reasoning`.

### `elements-reasoning-effort`

```tsx
import { ReasoningEffort } from "@/components/assistant-ui/elements/reasoning-effort";

<ReasoningEffort
  levels={[
    { key: "low", label: "Low", budget: 2000 },
    { key: "high", label: "High", budget: 16000 },
  ]}
  selectedKey="low"
  spent={850}
  onSelect={setLevel}
/>;
```

`spent` fills a bar against the selected level's `budget`, so use one unit for both.

## Turns

### `elements-streaming-text`

```tsx
import { StreamingText } from "@/components/assistant-ui/elements/streaming-text";

<StreamingText
  segments={[{ text: "Run" }, { text: "pnpm test", mono: true }]}
  count={3}
  streaming
/>;
```

`count` is the number of words shown across all segments, not characters or segments.

### `elements-message-pair`

```tsx
import { MessagePair } from "@/components/assistant-ui/elements/message-pair";

<MessagePair
  userMessage="What changed?"
  words={reply.split(" ")}
  visibleWords={reply.split(" ").length}
  streaming={false}
  onCopy={copyReply}
/>;
```

`variant="flat"` drops the user bubble.

### `elements-message-attachment`

```tsx
import { MessageAttachments } from "@/components/assistant-ui/elements/message-attachment";

<MessageAttachments
  attachments={[
    {
      id: "a1",
      name: "brief.pdf",
      size: "1.2 MB",
      kind: "document",
      pages: 14,
    },
  ]}
  onOpen={openAttachment}
/>;
```

An image's `swatch` is a CSS `background-image` value such as `url(...)`. A remote URL there needs its origin in `imageOrigins`.

### `elements-day-separator`

```tsx
import { DaySeparator } from "@/components/assistant-ui/elements/day-separator";

<DaySeparator
  messages={[
    { id: "1", day: "Today", time: "09:41", role: "user", text: "Morning" },
  ]}
/>;
```

It renders the messages too, not only the separator. A header appears whenever `day` differs from the previous entry's string.

### `elements-speaker-identity`

```tsx
import { SpeakerIdentity } from "@/components/assistant-ui/elements/speaker-identity";

<SpeakerIdentity
  turns={[
    { id: "1", kind: "agent", name: "Planner", text: "I split this in two." },
  ]}
/>;
```

`kind` is `"user"`, `"agent"`, `"subagent"` or `"tool"`.

### `elements-confidence-marker`

```tsx
import { ConfidenceMarker } from "@/components/assistant-ui/elements/confidence-marker";

<ConfidenceMarker
  claims={[
    {
      id: "c1",
      text: "Revenue grew 12%.",
      confidence: "grounded",
      basis: "Q3 report",
    },
  ]}
  hoveredId={hoveredId}
  onHover={setHoveredId}
/>;
```

`onHover` receives `""` when the pointer or focus leaves, so start `hoveredId` as `""`.

### `elements-message-timing`

```tsx
import { MessageTiming } from "@/components/assistant-ui/elements/message-timing";

<MessageTiming stats={[{ label: "First token", value: "420ms" }]} />;
```

A plain row of labeled values. The runtime-connected `message-timing` item measures them for you.

### `elements-directive-text`

```tsx
import { createDirectiveText } from "@/components/assistant-ui/elements/directive-text";

const MentionText = createDirectiveText({
  parse: (text) =>
    text
      .split(/(@\w+)/)
      .map((piece) =>
        piece.startsWith("@")
          ? { kind: "mention", type: "user", id: piece, label: piece.slice(1) }
          : { kind: "text", text: piece },
      ),
});

<MentionText text="Ask @ana about it" />;
```

`iconMap` in the second argument maps a mention's `type` to an icon component. The `directive-text` item is the same renderer with assistant-ui's own mention syntax.

## Actions on a turn

### `elements-message-actions`

```tsx
import { MessageActions } from "@/components/assistant-ui/elements/message-actions";

<MessageActions
  copied={copied}
  reaction={reaction}
  regenerating={false}
  onCopy={copyReply}
  onReactionChange={setReaction}
  onRegenerate={regenerate}
  onMore={openMenu}
/>;
```

All props are required. `onReactionChange` receives `null` when the active reaction is pressed again.

### `elements-message-branches`

```tsx
import { MessageBranches } from "@/components/assistant-ui/elements/message-branches";

<MessageBranches variants={answers} index={index} onIndexChange={setIndex} />;
```

### `elements-regenerate-menu`

```tsx
import { RegenerateMenu } from "@/components/assistant-ui/elements/regenerate-menu";

<RegenerateMenu
  options={[{ id: "deep", label: "Deeper model", detail: "slower" }]}
  open={isOpen}
  currentId="fast"
  onOpenChange={setIsOpen}
  onPick={regenerateWith}
/>;
```

Picking an option does not close the menu; set `open` to false in `onPick`.

### `elements-edit-message`

```tsx
import { EditMessage } from "@/components/assistant-ui/elements/edit-message";

<EditMessage
  value={draft}
  discardedReplies={2}
  editing={editing}
  onValueChange={setDraft}
  onStartEdit={startEdit}
  onSave={saveEdit}
  onCancel={cancelEdit}
/>;
```

### `elements-suggestions`

```tsx
import { Suggestions } from "@/components/assistant-ui/elements/suggestions";

<Suggestions
  suggestions={["Show the diff", "Write a test"]}
  selectedSuggestion={null}
  cycle={0}
  onSuggestion={send}
/>;
```

`variant="list"` stacks them full width.

### `elements-quote-reply`

```tsx
import { QuoteReply } from "@/components/assistant-ui/elements/quote-reply";

<QuoteReply
  before="The migration is "
  selection="safe to rerun"
  after=" on any branch."
  actions={[{ key: "quote", label: "Quote", icon: "quote" }]}
  toolbarVisible
  onAction={runQuoteAction}
/>;
```

It draws one fixed selection that you pass in and does not read the browser's selection. For real quoting in a thread install `quote`.

### `elements-feedback-dialog`

```tsx
import { FeedbackDialog } from "@/components/assistant-ui/elements/feedback-dialog";

<FeedbackDialog
  reasons={["Incorrect", "Too long"]}
  selected={selected}
  note={note}
  sent={sent}
  onToggleReason={toggleReason}
  onNoteChange={setNote}
  onSubmit={submitFeedback}
/>;
```

`onSubmit` has no arguments; read `selected` and `note` from your own state.

### `elements-message-queue`

```tsx
import { MessageQueue } from "@/components/assistant-ui/elements/message-queue";

<MessageQueue
  running="Refactor the parser"
  queued={[{ id: "q1", text: "Then update the docs" }]}
  onCancel={cancelQueued}
/>;
```

## Interrupted and refused turns

### `elements-error-state`

```tsx
import { ErrorState } from "@/components/assistant-ui/elements/error-state";

<ErrorState
  title="The model did not answer"
  detail="The provider timed out after 30 seconds."
  retrying={retrying}
  onRetry={retry}
/>;
```

### `elements-stopped-run`

```tsx
import { StoppedRun } from "@/components/assistant-ui/elements/stopped-run";

<StoppedRun
  words={partial.split(" ")}
  reason="Stopped by you"
  onContinue={continueRun}
  onDiscard={discardRun}
/>;
```

### `elements-guardrail-notice`

```tsx
import { GuardrailNotice } from "@/components/assistant-ui/elements/guardrail-notice";

<GuardrailNotice
  title="I can't share that"
  explanation="Customer records stay inside the support tool."
  policy="privacy"
  alternatives={["Summarize the ticket instead"]}
  onPick={send}
/>;
```

Pass `alternatives={[]}` to leave that block out.
