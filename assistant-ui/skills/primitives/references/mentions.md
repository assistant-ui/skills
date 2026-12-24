# Mentions and slash commands

A trigger popover opens when the user types a character such as `@` or `/`. A **directive** trigger inserts a reference into the message; an **action** trigger runs your code.

## Contents

- [Pick the building block](#pick-the-building-block)
- [Mentions and commands with the styled popover](#mentions-and-commands-with-the-styled-popover)
- [The same with primitives](#the-same-with-primitives)
- [Mention sources](#mention-sources)
- [Searching a server](#searching-a-server)
- [Rendering mentions in sent messages](#rendering-mentions-in-sent-messages)
- [Reading mentions on the server](#reading-mentions-on-the-server)
- [Inline chips](#inline-chips)
- [Commands with arguments](#commands-with-arguments)
- [Gotchas](#gotchas)

## Pick the building block

- `ComposerTriggerPopover`, an installable element, is the finished picker. Start here.
- `ComposerPrimitive.TriggerPopover` and its parts are the unstyled version, for your own markup.
- `unstable_useMentionAdapter`, `unstable_useSlashCommandAdapter` and `unstable_useLiveCompletionAdapter` produce the data for either. Hooks with the `unstable_` prefix can change in any release; the popover primitives are stable.

## Mentions and commands with the styled popover

```bash
npx shadcn@latest add @assistant-ui/composer-trigger-popover @assistant-ui/directive-text
```

```tsx title="components/composer-with-triggers.tsx"
"use client";

import {
  ComposerPrimitive,
  unstable_useMentionAdapter,
  unstable_useSlashCommandAdapter,
  useAui,
} from "@assistant-ui/react";
import { ComposerTriggerPopover } from "@/components/assistant-ui/elements/composer-trigger-popover.aui";

const people = [
  { id: "u_1", type: "user", label: "Ada", description: "Design" },
  { id: "u_2", type: "user", label: "Grace", description: "Backend" },
];

export function ComposerWithTriggers() {
  const aui = useAui();
  const mention = unstable_useMentionAdapter({ items: people });
  const slash = unstable_useSlashCommandAdapter({
    removeOnExecute: true,
    commands: [
      {
        id: "summarize",
        description: "Summarize this conversation",
        execute: () => aui.thread.append("Summarize this conversation."),
      },
    ],
  });

  return (
    <ComposerPrimitive.TriggerPopoverRoot>
      <ComposerPrimitive.Root className="relative">
        <ComposerPrimitive.Input
          aria-label="Message"
          placeholder="Type @ to mention, / for commands"
        />
        <ComposerPrimitive.Send>Send</ComposerPrimitive.Send>
        <ComposerTriggerPopover char="@" {...mention} />
        <ComposerTriggerPopover char="/" {...slash} />
      </ComposerPrimitive.Root>
    </ComposerPrimitive.TriggerPopoverRoot>
  );
}
```

`TriggerPopoverRoot` must wrap both the input and the popovers. The popover is positioned with `absolute bottom-full`, hence `relative` on the composer. The keyboard works from the input: arrows move, Enter or Tab selects, Escape closes, Backspace leaves a category.

By default a command leaves a chip such as `:command[/summarize]{name=summarize}` in the message. `removeOnExecute: true` removes the typed command instead.

## The same with primitives

Each `TriggerPopover` needs exactly one behavior child, `Directive` or `Action`. Without one it never opens.

```tsx title="components/mention-popover.tsx"
"use client";

import {
  ComposerPrimitive,
  unstable_useMentionAdapter,
} from "@assistant-ui/react";

export function MentionPopover() {
  const { adapter, directive } = unstable_useMentionAdapter();

  return (
    <ComposerPrimitive.TriggerPopover
      char="@"
      adapter={adapter}
      className="absolute bottom-full rounded-md border p-1"
    >
      <ComposerPrimitive.TriggerPopover.Directive {...directive} />
      <ComposerPrimitive.TriggerPopoverBack>
        Back
      </ComposerPrimitive.TriggerPopoverBack>
      <ComposerPrimitive.TriggerPopoverCategories>
        {(categories) =>
          categories.map((category) => (
            <ComposerPrimitive.TriggerPopoverCategoryItem
              key={category.id}
              categoryId={category.id}
              className="data-highlighted:bg-accent block"
            >
              {category.label}
            </ComposerPrimitive.TriggerPopoverCategoryItem>
          ))
        }
      </ComposerPrimitive.TriggerPopoverCategories>
      <ComposerPrimitive.TriggerPopoverItems>
        {(items) =>
          items.map((item, index) => (
            <ComposerPrimitive.TriggerPopoverItem
              key={item.id}
              item={item}
              index={index}
              className="data-highlighted:bg-accent block"
            >
              {item.label}
            </ComposerPrimitive.TriggerPopoverItem>
          ))
        }
      </ComposerPrimitive.TriggerPopoverItems>
    </ComposerPrimitive.TriggerPopover>
  );
}
```

For a command, replace `Directive` with `<ComposerPrimitive.TriggerPopover.Action {...slash.action} />`. Style the active row with `data-highlighted`, because focus never leaves the input. A flat source shows only `Items`, so render that part even when you skip categories.

## Mention sources

| `unstable_useMentionAdapter` option | Result |
| --- | --- |
| none | A flat list of the tools registered in the model context |
| `items` | A flat list of your entries |
| `items` and `includeModelContextTools: true` | One flat list with both; your entry wins when ids match |
| `categories: [{ id, label, items }]` | A first level of categories, then their entries |
| `categories` and `includeModelContextTools: true` | The same, with a "Tools" category added |

`includeModelContextTools` also takes `{ category, formatLabel, icon }` to name the tools category and turn `get_weather` into a readable label. Keep `items` and `categories` at module level or memoized.

An adapter of your own implements `TriggerAdapter`: `categories()`, `categoryItems(id)` and optionally `search(query)`. All are synchronous. An item is `{ id, type, label, description?, metadata? }`, with JSON-serializable metadata.

## Searching a server

```tsx title="components/user-mentions.tsx"
"use client";

import {
  defaultDirectiveFormatter,
  unstable_useLiveCompletionAdapter,
} from "@assistant-ui/react";
import { ComposerTriggerPopover } from "@/components/assistant-ui/elements/composer-trigger-popover.aui";

export function UserMentions({ workspaceId }: { workspaceId: string }) {
  const { adapter, isLoading } = unstable_useLiveCompletionAdapter({
    cacheKey: workspaceId,
    debounceMs: 150,
    fetcher: async (query) => {
      const response = await fetch(
        `/api/users?workspace=${workspaceId}&q=${encodeURIComponent(query)}`,
      );
      const users: { id: string; name: string }[] = await response.json();
      return users.map(({ id, name }) => ({ id, type: "user", label: name }));
    },
  });

  return (
    <ComposerTriggerPopover
      char="@"
      adapter={adapter}
      isLoading={isLoading}
      directive={{ formatter: defaultDirectiveFormatter }}
    />
  );
}
```

It drops answers to outdated queries. Change `cacheKey` when the account or workspace changes, or old results stay visible. A failed request shows an empty list.

## Rendering mentions in sent messages

A mention is text: `:user[Ada]{name=u_1}`. The `{name=...}` part is left out when id and label are equal. Without a renderer, users see that syntax in their own messages. `DirectiveText` draws it as a chip:

```tsx
import { MessagePrimitive } from "@assistant-ui/react";
import { DirectiveText } from "@/components/assistant-ui/elements/directive-text.aui";

const components = { Text: DirectiveText };

export function UserMessageText() {
  return <MessagePrimitive.Parts components={components} />;
}
```

To change the syntax, write a `DirectiveFormatter` (`serialize(item)` and `parse(text)`) and use the same one in the `Directive` and in `createDirectiveText(formatter)`.

## Reading mentions on the server

The model gets the directive text as written, which is often enough as a hint. To act on mentions, parse them with the same formatter. On the server, import it from `@assistant-ui/core` (add that package to your dependencies), which has no React components. `@assistant-ui/react` also works in a Next.js route handler, but not in every server runtime:

```ts title="lib/mentions.ts"
import { defaultDirectiveFormatter } from "@assistant-ui/core";

export function parseMentions(text: string) {
  return defaultDirectiveFormatter
    .parse(text)
    .filter((segment) => segment.kind === "mention")
    .map(({ type, id, label }) => ({ type, id, label }));
}
```

Check permissions for every id you get back. The user can type any directive by hand.

## Inline chips

In a `textarea`, a mention stays visible as raw text while the user writes. For real chips, swap the input for the Lexical one:

```bash
npm install @assistant-ui/react-lexical lexical @lexical/react @lexical/utils @lexical/history @lexical/plain-text
```

```tsx title="components/rich-composer.tsx"
"use client";

import { ComposerPrimitive } from "@assistant-ui/react";
import { LexicalComposerInput } from "@assistant-ui/react-lexical";
import { MentionPopover } from "@/components/mention-popover";

function MentionChip({ label }: { label: string }) {
  return <span className="bg-accent rounded px-1">@{label}</span>;
}

export function RichComposer() {
  return (
    <ComposerPrimitive.TriggerPopoverRoot>
      <ComposerPrimitive.Root className="relative">
        <LexicalComposerInput
          placeholder="Type @ to mention"
          directiveChip={MentionChip}
        />
        <ComposerPrimitive.Send>Send</ComposerPrimitive.Send>
        <MentionPopover />
      </ComposerPrimitive.Root>
    </ComposerPrimitive.TriggerPopoverRoot>
  );
}
```

It finds the directive triggers under the same root by itself, and the message text keeps the directive syntax. All `lexical` packages must have the same version. Your own Lexical plugins go in as children; `extensions` is read only on mount. It does not add pasted files as attachments, and it does not go through the form's `onSubmit`.

## Commands with arguments

By default the query ends at the first space. A `matcher` keeps it open, so `/translate en` stays one query:

```tsx title="components/translate-command.tsx"
"use client";

import {
  ComposerPrimitive,
  type TriggerAdapter,
  type TriggerMatcher,
  useAui,
} from "@assistant-ui/react";

const matchTranslate: TriggerMatcher = (text, char, cursor) => {
  if (!text.startsWith(char) || cursor < char.length) return null;
  const query = text.slice(char.length, cursor);
  if (query.includes("\n")) return null;
  // An open popover takes Enter, so close it for anything but this command.
  const [name = "", ...rest] = query.split(" ");
  const known =
    rest.length > 0 ? name === "translate" : "translate".startsWith(name);
  return known ? { query, offset: 0, endOffset: cursor } : null;
};

const adapter: TriggerAdapter = {
  categories: () => [],
  categoryItems: () => [],
  search: (query) => {
    const [name = "", ...rest] = query.split(" ");
    if (!"translate".startsWith(name)) return [];
    const language = rest.join(" ").trim();
    return [
      {
        id: "translate",
        type: "command",
        label: `/translate ${language || "<language>"}`,
        metadata: { language },
      },
    ];
  },
};

export function TranslateCommand() {
  const aui = useAui();

  return (
    <ComposerPrimitive.TriggerPopover
      char="/"
      matcher={matchTranslate}
      adapter={adapter}
    >
      <ComposerPrimitive.TriggerPopover.Action
        removeOnExecute
        onExecute={(item) => {
          const language = item.metadata?.language;
          if (language) aui.thread.append(`Translate to ${language}.`);
        }}
      />
      <ComposerPrimitive.TriggerPopoverItems>
        {(items) =>
          items.map((item) => (
            <ComposerPrimitive.TriggerPopoverItem key={item.id} item={item}>
              {item.label}
            </ComposerPrimitive.TriggerPopoverItem>
          ))
        }
      </ComposerPrimitive.TriggerPopoverItems>
    </ComposerPrimitive.TriggerPopover>
  );
}
```

Carry the arguments in `metadata`. By the time `onExecute` runs with `removeOnExecute`, the text is already gone from the composer.

## Gotchas

**The popover never opens.** Check, in this order: the input is inside `TriggerPopoverRoot`; the `TriggerPopover` has a `Directive` or `Action` child; `adapter` is set; the character is at the start or after a space.

**The popover opens empty.** Only `Categories` is rendered, but the source is flat. Add `TriggerPopoverItems`.

**Two triggers, one works.** Each `char` can be registered once per root, and one must not be a prefix of another. The console shows a warning.
