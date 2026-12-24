# Action bar

`ActionBarPrimitive` holds the buttons of one message. It must be inside `MessagePrimitive.Root`.

## A full assistant bar

```tsx title="components/assistant-action-bar.tsx"
"use client";

import {
  ActionBarMorePrimitive,
  ActionBarPrimitive,
  AuiIf,
} from "@assistant-ui/react";

export function AssistantActionBar() {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="flex gap-2"
    >
      <ActionBarPrimitive.Copy>
        <AuiIf condition={(s) => s.message.isCopied}>Copied</AuiIf>
        <AuiIf condition={(s) => !s.message.isCopied}>Copy</AuiIf>
      </ActionBarPrimitive.Copy>

      <ActionBarPrimitive.Reload>Regenerate</ActionBarPrimitive.Reload>

      <AuiIf condition={(s) => s.thread.capabilities.feedback}>
        <ActionBarPrimitive.FeedbackPositive className="data-submitted:font-bold">
          Good
        </ActionBarPrimitive.FeedbackPositive>
        <ActionBarPrimitive.FeedbackNegative className="data-submitted:font-bold">
          Bad
        </ActionBarPrimitive.FeedbackNegative>
      </AuiIf>

      <AuiIf condition={(s) => s.thread.capabilities.speech}>
        <AuiIf condition={(s) => s.message.speech == null}>
          <ActionBarPrimitive.Speak>Read aloud</ActionBarPrimitive.Speak>
        </AuiIf>
        <AuiIf condition={(s) => s.message.speech != null}>
          <ActionBarPrimitive.StopSpeaking>
            Stop
          </ActionBarPrimitive.StopSpeaking>
        </AuiIf>
      </AuiIf>

      <ActionBarMorePrimitive.Root>
        <ActionBarMorePrimitive.Trigger aria-label="More actions">
          ...
        </ActionBarMorePrimitive.Trigger>
        <ActionBarMorePrimitive.Content
          align="start"
          className="bg-popover rounded-md border p-1"
        >
          <ActionBarPrimitive.ExportMarkdown asChild>
            <ActionBarMorePrimitive.Item>
              Export as Markdown
            </ActionBarMorePrimitive.Item>
          </ActionBarPrimitive.ExportMarkdown>
        </ActionBarMorePrimitive.Content>
      </ActionBarMorePrimitive.Root>
    </ActionBarPrimitive.Root>
  );
}
```

For user messages the bar usually holds `ActionBarPrimitive.Edit` only ([messages](./messages.md#editing)).

## Buttons

| Button | Disabled when | Notes |
| --- | --- | --- |
| `Copy` | No text, or the answer is still running | `copiedDuration` (3000 ms) sets how long `data-copied` and `s.message.isCopied` last |
| `Reload` | During a run, on user messages, or without `capabilities.reload` | Adds a branch |
| `Edit` | While editing or sending, or without `capabilities.edit` | |
| `FeedbackPositive`, `FeedbackNegative` | Never | Set `data-submitted` and `aria-pressed`. Without a feedback adapter the click only marks the message locally and nothing is sent, so gate them |
| `Speak`, `StopSpeaking` | No speech adapter or no text; nothing playing | Escape also stops the voice |
| `ExportMarkdown` | No text, or the answer is still running | Downloads a file, named by `filename`, or calls `onExport(content)` |
| `RefreshRun` | Unless another session is still writing this last message | Assistant Cloud only |

`Reload` on an external store needs `onReload`, and feedback and speech need their adapters ([runtime](../../runtime/references/adapters.md)).

`Copy` and `ExportMarkdown` take the message's text parts. For anything else, build a button with `useAui()` and `aui.message`: `getCopyText()`, `reload({ runConfig })`, `submitFeedback({ type, comment })`, `delete()`. Regenerating with another model, for example, is `aui.message.reload({ runConfig: { custom: { model } } })`.

Clipboard access needs HTTPS or localhost. When the browser refuses it, the button shows no `copied` state and reports no error.

## Hiding rules

| Prop | Values | Effect |
| --- | --- | --- |
| `hideWhenRunning` | `false` | Hides the bar on every message while the thread runs |
| `autohide` | `"never"`, `"not-last"`, `"always"` | Hides the bar until the pointer is over the message; `"not-last"` keeps it on the last message |
| `autohideFloat` | `"never"`, `"single-branch"`, `"always"` | Sets `data-floating` on a bar that hover revealed, so you can position it as an overlay |

Hidden means not rendered:

- Reserve the row's height, or the layout jumps on hover.
- A hidden bar cannot be reached with Tab. Leave `autohide` at `"never"`, or fade the bar with CSS (`opacity-0 group-hover:opacity-100 focus-within:opacity-100`), where keyboard access to older messages matters.
- An open `ActionBarMorePrimitive` menu keeps its bar visible. A dropdown from another library does not, so the bar disappears from under it.

## Overflow menu

`ActionBarMorePrimitive` is a Radix dropdown menu. To put an action in it, wrap the menu item with the action and `asChild`, as in the example. The menu closes on selection and keeps arrow-key navigation. `Content` portals to `document.body`; pass `portalProps={{ container }}` to change that.
