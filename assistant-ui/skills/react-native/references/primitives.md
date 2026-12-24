# Native primitives

Primitives are unstyled wrappers around React Native components that read and drive the runtime. Use them when the kit's look does not fit, or for a part the kit does not have. They need no Uniwind.

## Contents

- [A complete screen](#a-complete-screen)
- [Lists](#lists)
- [Message parts](#message-parts)
- [Composer](#composer)
- [Actions and branches](#actions-and-branches)
- [Thread list](#thread-list)
- [Conventions](#conventions)
- [Web parts without a native counterpart](#web-parts-without-a-native-counterpart)

## A complete screen

Render this under `AssistantRuntimeProvider`.

```tsx title="components/chat.tsx"
import {
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
} from "@assistant-ui/react-native";
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";

export function Chat() {
  return (
    <ThreadPrimitive.Root style={styles.fill}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <AuiIf condition={(s) => s.thread.isEmpty}>
          <Text style={styles.empty}>Send a message to begin.</Text>
        </AuiIf>
        <ThreadPrimitive.MessagesFlatList
          style={styles.fill}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
        >
          {() => <Message />}
        </ThreadPrimitive.MessagesFlatList>
        <Composer />
      </KeyboardAvoidingView>
    </ThreadPrimitive.Root>
  );
}

function Message() {
  const isUser = useAuiState((s) => s.message.role === "user");
  return (
    <MessagePrimitive.Root style={isUser ? styles.user : styles.assistant}>
      <MessagePrimitive.Parts>
        {({ part }) => {
          switch (part.type) {
            case "text":
              return <Text style={styles.text}>{part.text}</Text>;
            case "tool-call":
              return part.toolUI ?? <Text>Used {part.toolName}</Text>;
            default:
              return null;
          }
        }}
      </MessagePrimitive.Parts>
      <ErrorPrimitive.Root>
        <ErrorPrimitive.Message style={styles.error} />
      </ErrorPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root style={styles.composer}>
      <ComposerPrimitive.Input
        style={styles.input}
        placeholder="Message"
        accessibilityLabel="Message input"
        multiline
      />
      <AuiIf condition={(s) => !s.composer.canCancel}>
        <ComposerPrimitive.Send style={styles.button}>
          <Text>Send</Text>
        </ComposerPrimitive.Send>
      </AuiIf>
      <AuiIf condition={(s) => s.composer.canCancel}>
        <ComposerPrimitive.Cancel style={styles.button}>
          <Text>Stop</Text>
        </ComposerPrimitive.Cancel>
      </AuiIf>
    </ComposerPrimitive.Root>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  empty: { padding: 24, textAlign: "center" },
  list: { gap: 12, padding: 16 },
  user: {
    alignSelf: "flex-end",
    maxWidth: "85%",
    borderRadius: 16,
    padding: 12,
    backgroundColor: "#e4e4e7",
  },
  assistant: { alignSelf: "stretch" },
  text: { fontSize: 16, lineHeight: 24 },
  error: { color: "#dc2626" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 12,
  },
  input: {
    flex: 1,
    maxHeight: 160,
    borderWidth: 1,
    borderRadius: 20,
    padding: 12,
  },
  button: { minHeight: 48, justifyContent: "center", paddingHorizontal: 12 },
});
```

Below a navigation header, add the header's height as `keyboardVerticalOffset`, or the keyboard covers the composer.

## Lists

| Part | Use it for |
| --- | --- |
| `ThreadPrimitive.MessagesFlatList` | The default. One row per message, each scoped to its message. |
| `ThreadPrimitive.RowsFlatList` | Long agent runs, where one assistant message holds many parts. Rows are messages, parts or part groups, and turn ends, so only visible parts mount. Supports `inverted`. |

Both take `FlatList` props except `data` and `renderItem`, forward a ref to the list, and follow new content while the reader is at the bottom. Four props switch that off separately, all `true` by default: `autoScroll`, `scrollToBottomOnRunStart`, `scrollToBottomOnInitialize`, `scrollToBottomOnThreadSwitch`. Do not set `inverted` on `MessagesFlatList`; its scrolling assumes the normal direction. `history` pages older messages in: see [custom-backend](./custom-backend.md#page-a-long-history).

```tsx title="components/agent-rows.tsx"
import {
  MessagePrimitive,
  ThreadPrimitive,
  groupPartByType,
} from "@assistant-ui/react-native";
import { Text, View } from "react-native";

const groupBy = groupPartByType({ reasoning: ["group-reasoning"] });

export function AgentRows() {
  return (
    <ThreadPrimitive.RowsFlatList inverted groupBy={groupBy}>
      {(info) => {
        if (info.type === "message") return <MessagePrimitive.Content />;
        if (info.type === "turn-end") return <View style={{ height: 24 }} />;
        const { part, children } = info;
        switch (part.type) {
          case "group-reasoning":
            return <View style={{ opacity: 0.6 }}>{children}</View>;
          case "text":
          case "reasoning":
            return <Text>{part.text}</Text>;
          case "tool-call":
            return part.toolUI ?? <Text>{part.toolName}</Text>;
          default:
            return null;
        }
      }}
    </ThreadPrimitive.RowsFlatList>
  );
}
```

Keep `groupBy` at module scope. A new function on every render rebuilds every row.

## Message parts

| Part | Notes |
| --- | --- |
| `MessagePrimitive.Parts` | Render function per part, or a `components` map. In the function, `part.toolUI` and `part.dataRendererUI` are the registered renderers. |
| `MessagePrimitive.GroupedParts` | Same, with adjacent parts grouped by `groupBy`. The kit's `Thread` uses it. |
| `MessagePrimitive.Content` | Shortcut with `renderText`, `renderToolCall`, `renderImage`, `renderReasoning`, `renderSource`, `renderFile`, `renderData`. Text, images and registered tool and data UIs render without a prop; reasoning, sources and files render nothing until you pass one. |
| `MessagePrimitive.Attachments` | Render function per attachment of a user message. |
| `MessagePrimitive.Quote` | Render function with `{ text, messageId }`, when the message carries a quote. |
| `MessagePartPrimitive.Text`, `.Image` | Read the part in scope, for your own part components. |
| `ErrorPrimitive.Root`, `.Message` | Render nothing while the message has no error. |

Text renders as a plain `Text`. For Markdown, install the kit's `markdown-text`, or pass a native Markdown component. An `Image` without dimensions has zero height on native; the default fills the width in a square box.

## Composer

| Part | Notes |
| --- | --- |
| `Root` | A `View`. |
| `Input` | A `TextInput`. `value` and `onChangeText` are managed. Enter sends on web only, and `submitMode="none"` turns that off; on a device the send button submits. |
| `Send`, `Cancel` | Disabled when they cannot act. An explicit `disabled` prop replaces that check, so do not pass `disabled={false}`. |
| `Attachments` | Render function per pending attachment, with `AttachmentPrimitive.Root`, `Name`, `Thumb` and `Remove` inside. `Thumb` is a text label, not an image. |
| `AddAttachment` | Opens nothing by itself: launch a picker in `onPress`. See [adapters](./adapters.md#images). |
| `Quote`, `QuoteText`, `QuoteDismiss` | Shown while `s.composer.quote` is set. |
| `Queue` | Render function per queued message, with `QueueItemPrimitive.Text`, `Steer` and `Remove`. |

Inside a message, the same composer parts bind to that message's edit composer. Show it when the message is being edited:

```tsx title="components/user-message.tsx"
import {
  ActionBarPrimitive,
  ComposerPrimitive,
  MessagePrimitive,
  useAuiState,
} from "@assistant-ui/react-native";
import { Text } from "react-native";

export function UserMessage() {
  const isEditing = useAuiState((s) => s.message.composer.isEditing);

  if (isEditing) {
    return (
      <ComposerPrimitive.Root>
        <ComposerPrimitive.Input multiline autoFocus />
        <ComposerPrimitive.Cancel>
          <Text>Cancel</Text>
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send>
          <Text>Update</Text>
        </ComposerPrimitive.Send>
      </ComposerPrimitive.Root>
    );
  }

  return (
    <MessagePrimitive.Root>
      <MessagePrimitive.Content />
      <ActionBarPrimitive.Edit>
        <Text>Edit</Text>
      </ActionBarPrimitive.Edit>
    </MessagePrimitive.Root>
  );
}
```

## Actions and branches

```tsx title="components/message-actions.tsx"
import {
  ActionBarPrimitive,
  AuiIf,
  BranchPickerPrimitive,
} from "@assistant-ui/react-native";
import * as Clipboard from "expo-clipboard";
import { Text, View } from "react-native";

const copyToClipboard = async (text: string) => {
  await Clipboard.setStringAsync(text);
};

export function MessageActions() {
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <ActionBarPrimitive.Copy copyToClipboard={copyToClipboard}>
        {({ isCopied }) => <Text>{isCopied ? "Copied" : "Copy"}</Text>}
      </ActionBarPrimitive.Copy>
      <ActionBarPrimitive.Reload>
        <Text>Retry</Text>
      </ActionBarPrimitive.Reload>
      <AuiIf condition={(s) => s.message.branchCount > 1}>
        <BranchPickerPrimitive.Previous accessibilityLabel="Previous version">
          <Text>Back</Text>
        </BranchPickerPrimitive.Previous>
        <Text>
          <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
        </Text>
        <BranchPickerPrimitive.Next accessibilityLabel="Next version">
          <Text>Next</Text>
        </BranchPickerPrimitive.Next>
      </AuiIf>
    </View>
  );
}
```

`Copy` stays disabled without `copyToClipboard`. `Speak` and `StopSpeaking` need a speech adapter, `FeedbackPositive` and `FeedbackNegative` a feedback adapter: see [adapters](./adapters.md). Native has no `ActionBarPrimitive.Root`, so hide actions during a run with `AuiIf`.

## Thread list

```tsx title="components/threads.tsx"
import {
  ThreadListItemPrimitive,
  ThreadListPrimitive,
} from "@assistant-ui/react-native";
import { Text } from "react-native";

export function Threads() {
  return (
    <ThreadListPrimitive.Root style={{ flex: 1 }}>
      <ThreadListPrimitive.New>
        <Text>New chat</Text>
      </ThreadListPrimitive.New>
      <ThreadListPrimitive.Items
        renderItem={() => (
          <ThreadListItemPrimitive.Root style={{ flexDirection: "row" }}>
            <ThreadListItemPrimitive.Trigger style={{ flex: 1 }}>
              {({ isActive }) => (
                <Text style={{ fontWeight: isActive ? "600" : "400" }}>
                  <ThreadListItemPrimitive.Title fallback="New chat" />
                </Text>
              )}
            </ThreadListItemPrimitive.Trigger>
            <ThreadListItemPrimitive.Archive>
              <Text>Archive</Text>
            </ThreadListItemPrimitive.Archive>
          </ThreadListItemPrimitive.Root>
        )}
      />
    </ThreadListPrimitive.Root>
  );
}
```

`Items` is a `FlatList` over the regular threads and takes `renderItem`, not children. `Delete` and `Unarchive` work the same way. For archived threads, map `s.threads.archivedThreadIds` and wrap each row in `ThreadListItemByIndexProvider` with `archived`. There is no load-more part: call `aui.threads.loadMore()` in `onEndReached` while `s.threads.hasMore` is true.

## Conventions

- **Your own button.** Every pressable part accepts `asChild` and passes its press handler, disabled state and role to its single child, which must forward them to a pressable.
- **Conditions.** Use `AuiIf` with a selector. `ThreadPrimitive.Messages`, `Empty`, `If` and the other `If` parts exist but are deprecated.
- **Scopes.** Message, attachment, queue, suggestion and thread list item parts work only inside the list that scopes them. Outside it they throw.
- **Suggestions.** `ThreadPrimitive.Suggestions` with a render function, then `SuggestionPrimitive.Trigger`, `Title` and `Description`. Add `send` to the trigger to submit at once.

## Web parts without a native counterpart

An agent porting a web example will look for these. They are not exported from the native package:

- `ThreadPrimitive.Viewport`, `ViewportFooter`, `ScrollToBottom`, `LoadEarlier`. The lists above replace them.
- `ComposerPrimitive.AttachmentDropzone`, `Dictate`, `DictationTranscript` and all trigger popover parts (mentions, slash commands).
- `ActionBarPrimitive.Root`, `ExportMarkdown`; `BranchPickerPrimitive.Root`; `ThreadListPrimitive.LoadMore`.
- `AssistantModalPrimitive`, `SelectionToolbarPrimitive`, `ActionBarMorePrimitive`, `ThreadListItemMorePrimitive`.
