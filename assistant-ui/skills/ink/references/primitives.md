# Terminal primitives

All primitives come from `@assistant-ui/react-ink` as namespaces. A `Root` is an Ink `Box`, a text part is an Ink `Text`, and each accepts the Ink props of that element. Parts named as actions are focusable: Tab reaches them, and Enter or Space activates them.

Contents: [Namespaces](#namespaces) | [Messages and parts](#messages-and-parts) | [Tool calls](#tool-calls) | [Composer](#composer) | [Slash commands](#slash-commands) | [Markdown](#markdown) | [Diffs](#diffs) | [Progress and status](#progress-and-status) | [Thread list](#thread-list) | [Layout and size](#layout-and-size)

## Namespaces

| Namespace | Parts |
| --- | --- |
| `ThreadPrimitive` | `Root`, `Messages`, `MessageByIndex`, `Suggestions`, `Suggestion` |
| `MessagePrimitive` | `Root`, `Parts`, `PartByIndex`, `Attachments`, `Quote`, `Error` |
| `MessagePartPrimitive` | `Text`, `Reasoning`, `Source`, `Image`, `File`, `Data`, `InProgress`, `Messages` |
| `ComposerPrimitive` | `Root`, `Input`, `Send`, `Cancel`, `Attachments`, `AddAttachment`, `Queue`, `Quote`, `QuoteText`, `QuoteDismiss` |
| `ActionBarPrimitive` | `Copy`, `Edit`, `Reload`, `FeedbackPositive`, `FeedbackNegative` |
| `BranchPickerPrimitive` | `Previous`, `Next`, `Number`, `Count` |
| `AttachmentPrimitive` | `Root`, `Name`, `Thumb`, `Status`, `Remove` |
| `QueueItemPrimitive` | `Text`, `Steer`, `Remove` |
| `SuggestionPrimitive` | `Title`, `Description`, `Trigger` |
| `ChainOfThoughtPrimitive` | `Root`, `AccordionTrigger`, `Parts` |
| `ThreadListPrimitive` | `Root`, `New`, `Items` |
| `ThreadListItemPrimitive` | `Root`, `Title`, `Trigger`, `Archive`, `Unarchive`, `Delete` |
| `ToolCallPrimitive` | `Fallback` |
| `ErrorPrimitive` | `Root`, `Message` |
| `LoadingPrimitive` | `Root`, `Spinner`, `Text`, `ElapsedTime` |
| `StatusBarPrimitive` | `Root`, `Status`, `ModelName`, `MessageCount`, `TokenCount`, `Latency` |
| `DiffPrimitive`, `DiffView` | `Root`, `Header`, `Content`, `Line`, `Stats` |
| `ChecklistPrimitive`, `LiveChecklist` | `Root`, `Item`, `Progress` |
| `TextInput` | A text field that is not bound to the composer |

For conditions use `AuiIf`, for example `<AuiIf condition={(s) => s.thread.isEmpty}>`.

The web package's popovers for mentions and slash commands, its scroll viewport and its selection toolbar have no terminal version.

The children of an action can be a function, which receives `{ isFocused, disabled }`. Use it, because the terminal draws no focus ring:

```tsx
import { ActionBarPrimitive } from "@assistant-ui/react-ink";
import { Text } from "ink";

export function RetryButton() {
  return (
    <ActionBarPrimitive.Reload>
      {({ isFocused }) => <Text inverse={isFocused}>[Retry]</Text>}
    </ActionBarPrimitive.Reload>
  );
}
```

## Messages and parts

`MessagePrimitive.Parts` takes either a render function, as in [SKILL.md](../SKILL.md), or a `components` map. The map keeps the terminal defaults for everything you leave out:

```tsx
import {
  MessagePartPrimitive,
  MessagePrimitive,
  ToolCallPrimitive,
} from "@assistant-ui/react-ink";
import { MarkdownTextPrimitive } from "@assistant-ui/react-ink-markdown";

export function AssistantParts() {
  return (
    <MessagePrimitive.Parts
      components={{
        Text: () => <MarkdownTextPrimitive />,
        Reasoning: () => <MessagePartPrimitive.Reasoning dimColor />,
        tools: { Fallback: ToolCallPrimitive.Fallback },
      }}
    />
  );
}
```

| Part | Default |
| --- | --- |
| text | Plain text, with a yellow `...` while it streams. Not markdown. |
| reasoning | The full text |
| source | Title and URL |
| image, file, data | A label such as `[image: chart.png]`. Never the bytes. |
| tool call | Nothing, unless the toolkit has a `render` for it or you pass `tools.Fallback` |

With a render function there are no defaults. A tool call part then has `toolUI`, the registered renderer or `null`, and a data part has `dataRendererUI`.

## Tool calls

`ToolCallPrimitive.Fallback` shows the name, a status sign (`+` done, `x` failed, `?` waiting) and a one-line result. While it runs, waits or has failed, it opens and shows the arguments and the output. For a pending approval it draws Allow and Deny.

| Prop | Default |
| --- | --- |
| `expanded` | Automatic. Pass a boolean to fix it. |
| `maxArgLines`, `maxResultLines` | 20 |
| `maxResultPreviewLines` | 1 |
| `renderHeader`, `renderArgs`, `renderResult` | Replace one section |

The buttons appear only for a plain yes or no decision. If a tool has its own `render`, that component has to draw the approval, with the `approval` and `respondToApproval` props.

## Composer

`ComposerPrimitive.Input` is a line editor bound to the composer.

| Prop | Default | Effect |
| --- | --- | --- |
| `submitOnEnter` | `false` | Enter sends |
| `multiLine` | `false` | Enter inserts a line break, unless `submitOnEnter` is set |
| `autoFocus` | `true` | Takes the focus on mount if nothing has it |
| `placeholder` | | |
| `onSubmit(text)` | | Replaces the send, see below |

| Key | Action |
| --- | --- |
| Left, Right | One character. An emoji or an accented letter counts as one. |
| Up, Down | Between lines, only with `multiLine`. Otherwise they are free for your app. |
| Home, End | Start and end of the text, or of the line with `multiLine` |
| Ctrl A, Ctrl E | Start and end of the line |
| Alt B, Alt F | One word back or forward |
| Backspace, Delete, Ctrl D | Delete one character before or after the cursor |
| Ctrl W, Alt D | Delete the word before or after |
| Ctrl U, Ctrl K | Delete to the start or end of the line |
| Shift Enter | Line break, with `multiLine` |
| Ctrl J | Line break, with `multiLine`. Works in every terminal. |

- Many terminals send the same code for Enter and Shift Enter. Render with `render(<App />, { kittyKeyboard: { mode: "auto" } })` so that terminals with the kitty keyboard protocol report the difference, and tell users about Ctrl J.
- The Alt keys need a terminal that sends Option or Alt as Meta. In macOS Terminal this is the setting "Use Option as Meta key".
- Pasted line breaks are removed in a single-line field.
- Enter during a run does nothing and keeps the text, unless the runtime has a message queue.

Give the user a way to stop a run. A key works from anywhere:

```tsx
import { useAui, useAuiState } from "@assistant-ui/react-ink";
import { useInput } from "ink";

export function StopOnEscape() {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  useInput(
    (_input, key) => {
      if (key.escape) aui.thread.cancelRun();
    },
    { isActive: isRunning },
  );
  return null;
}
```

Combine it with the `Composer` from [SKILL.md](../SKILL.md), because Escape also takes the focus away from the input.

## Slash commands

`onSubmit` receives the text instead of the default send. Handle your commands, and call `aui.composer.send()` for the rest:

```tsx
import {
  ComposerPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react-ink";
import { useApp } from "ink";

export function CommandInput() {
  const aui = useAui();
  const { exit } = useApp();
  const isRunning = useAuiState((s) => s.thread.isRunning);

  const submit = (text: string) => {
    const command = text.trim();
    if (command === "/exit") return exit();
    if (command === "/new") {
      aui.composer.setText("");
      aui.threads.switchToNewThread();
      return;
    }
    if (!isRunning) aui.composer.send();
  };

  return (
    <ComposerPrimitive.Input
      submitOnEnter
      placeholder="Message, /new or /exit"
      onSubmit={submit}
    />
  );
}
```

Add the focus handling of the `Composer` from [SKILL.md](../SKILL.md) here too. The check for `isRunning` is needed: your handler replaces the built-in one, and with a local runtime a send during a run cancels that run.

## Markdown

`@assistant-ui/react-ink-markdown` prints markdown with ANSI styles.

| Export | Use |
| --- | --- |
| `MarkdownTextPrimitive` | Inside a text or reasoning part. Reads the text itself. Has `preprocess`. |
| `MarkdownText` | Anywhere, with a `text` prop |
| `useShikiHighlighter({ theme?, langs? })` | Returns a `highlighter` for code blocks, once loaded. Install `shiki`. |

```tsx
import {
  MarkdownTextPrimitive,
  useShikiHighlighter,
} from "@assistant-ui/react-ink-markdown";

export function CodeAwareText() {
  const highlighter = useShikiHighlighter({
    theme: "github-dark",
    langs: ["typescript", "bash"],
  });
  return <MarkdownTextPrimitive {...(highlighter && { highlighter })} />;
}
```

Both components also take `theme`, `width`, `wrap`, `codeBox`, `codeGutter`, `hyperlinks` and table options. The width follows the terminal, so pass `width` when the text sits in a narrower column. Load the highlighter once at the top of the app and hand it down, since each call creates its own.

## Diffs

```tsx
import { DiffView } from "@assistant-ui/react-ink";

export function EditPreview({ patch }: { patch: string }) {
  return <DiffView patch={patch} contextLines={3} maxLines={60} />;
}
```

`DiffView` takes a unified diff in `patch`, or `oldFile` and `newFile` as `{ content, name }`. Line numbers are on by default. For your own layout, `DiffPrimitive.Root` takes files that are already parsed, and `Content` accepts `renderLine` and `renderFold`.

## Progress and status

`LoadingPrimitive.Root` renders only during a run. The spinner has the variants `spinner`, `dots`, `pulse`, `bar` and `bounce`.

`LiveChecklist` inside a message turns its tool calls into a list with progress. Outside of a message, or for your own steps, pass `items` as `{ id, text, status, detail?, children? }` with the status `pending`, `running`, `complete` or `error`.

```tsx
import { LiveChecklist, StatusBarPrimitive } from "@assistant-ui/react-ink";

export function Plan() {
  return <LiveChecklist title="Plan" showProgress />;
}

export function StatusBar() {
  return (
    <StatusBarPrimitive.Root gap={2}>
      <StatusBarPrimitive.ModelName name="gpt-6-luna" dimColor />
      <StatusBarPrimitive.Status dimColor />
      <StatusBarPrimitive.MessageCount dimColor />
      <StatusBarPrimitive.TokenCount dimColor />
    </StatusBarPrimitive.Root>
  );
}
```

`ModelName` prints what you pass. `TokenCount` and `Latency` come from the timing that the runtime records for each message, and render nothing without it.

## Thread list

`ThreadListPrimitive.Items` takes `renderItem`, not children. Each item is in the scope of its thread.

```tsx
import {
  ThreadListItemPrimitive,
  ThreadListPrimitive,
} from "@assistant-ui/react-ink";
import { Text } from "ink";

export function ThreadList() {
  return (
    <ThreadListPrimitive.Root flexDirection="column">
      <ThreadListPrimitive.New>
        {({ isFocused }) => <Text inverse={isFocused}>+ New chat</Text>}
      </ThreadListPrimitive.New>
      <ThreadListPrimitive.Items
        renderItem={() => (
          <ThreadListItemPrimitive.Trigger>
            {({ isFocused, isActive }) => (
              <Text inverse={isFocused} bold={isActive}>
                <ThreadListItemPrimitive.Title fallback="Untitled" />
              </Text>
            )}
          </ThreadListItemPrimitive.Trigger>
        )}
      />
    </ThreadListPrimitive.Root>
  );
}
```

It lists the regular threads. For archived ones, read `s.threads.archivedThreadIds`. A long list means many Tab stops, so for a real picker handle the arrow keys with `useInput` and call `aui.threads.switchToThread(id)`.

## Layout and size

- `windowSize` on `ThreadPrimitive.Messages` keeps that many recent messages live, plus `windowOverscan` (4). Older ones move to the terminal's scrollback. They are printed as they were, so an edit or a branch change does not alter them.
- `render(<App />, { alternateScreen: true })` runs full screen like an editor, without scrollback. Do not combine it with `windowSize`, since the printed messages could not be scrolled to.
- A `Box` cannot scroll. Use the scrollback or your own window over the data.
