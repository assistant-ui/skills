# Building the list

Edit the installed `components/assistant-ui/elements/thread-list.aui.tsx` when you want it to look different. Build from primitives when the structure differs: other rows, other groups, another place in the page.

## Contents

- [Rows and menu](#rows-and-menu)
- [Parts](#parts)
- [Groups and search](#groups-and-search)
- [Rename in the row](#rename-in-the-row)
- [Load more while scrolling](#load-more-while-scrolling)
- [Keyboard and accessibility](#keyboard-and-accessibility)

## Rows and menu

```tsx title="components/conversations.tsx"
import {
  AuiIf,
  ThreadListItemMorePrimitive,
  ThreadListItemPrimitive,
  ThreadListPrimitive,
  useAuiState,
} from "@assistant-ui/react";

export function ConversationRow() {
  const isRunning = useAuiState((s) => s.threadListItem.isRunning);
  const isArchived = useAuiState((s) => s.threadListItem.status === "archived");

  return (
    <ThreadListItemPrimitive.Root className="group data-active:bg-muted flex items-center rounded-md">
      <ThreadListItemPrimitive.Trigger className="min-w-0 flex-1 truncate px-3 py-2 text-start text-sm">
        <ThreadListItemPrimitive.Title fallback="New chat" />
        {isRunning && <span className="ms-2 text-xs">Replying</span>}
      </ThreadListItemPrimitive.Trigger>

      <ThreadListItemMorePrimitive.Root sharedFocusGroup>
        <ThreadListItemMorePrimitive.Trigger aria-label="More" className="px-2">
          ...
        </ThreadListItemMorePrimitive.Trigger>
        <ThreadListItemMorePrimitive.Content className="bg-popover rounded-md border p-1">
          {isArchived ? (
            <ThreadListItemPrimitive.Unarchive asChild>
              <ThreadListItemMorePrimitive.Item>
                Restore
              </ThreadListItemMorePrimitive.Item>
            </ThreadListItemPrimitive.Unarchive>
          ) : (
            <ThreadListItemPrimitive.Archive asChild>
              <ThreadListItemMorePrimitive.Item>
                Archive
              </ThreadListItemMorePrimitive.Item>
            </ThreadListItemPrimitive.Archive>
          )}
          <ThreadListItemMorePrimitive.Separator className="bg-border my-1 h-px" />
          <ThreadListItemPrimitive.Delete asChild>
            <ThreadListItemMorePrimitive.Item>
              Delete
            </ThreadListItemMorePrimitive.Item>
          </ThreadListItemPrimitive.Delete>
        </ThreadListItemMorePrimitive.Content>
      </ThreadListItemMorePrimitive.Root>
    </ThreadListItemPrimitive.Root>
  );
}

export function Conversations() {
  return (
    <ThreadListPrimitive.Root className="flex flex-col gap-1">
      <ThreadListPrimitive.New>New chat</ThreadListPrimitive.New>

      <AuiIf condition={(s) => s.threads.isLoading}>
        <p role="status">Loading conversations</p>
      </AuiIf>
      <ThreadListPrimitive.Items>
        {() => <ConversationRow />}
      </ThreadListPrimitive.Items>
      <ThreadListPrimitive.LoadMore>Load more</ThreadListPrimitive.LoadMore>

      <AuiIf condition={(s) => s.threads.archivedThreadIds.length > 0}>
        <h2>Archived</h2>
        <ThreadListPrimitive.Items archived>
          {() => <ConversationRow />}
        </ThreadListPrimitive.Items>
      </AuiIf>
    </ThreadListPrimitive.Root>
  );
}
```

`Items` puts every row in its own `threadListItem` scope, so the row takes no props: primitives, `useAuiState((s) => s.threadListItem...)` and `aui.threadListItem` all mean that row. The render function also receives `{ threadListItem }`; read it there for simple rows, and use a component without props, as above, when rows are heavier.

## Parts

| Part | Element | Notes |
| --- | --- | --- |
| `ThreadListPrimitive.Root` | `div` | Container that gives the rows arrow key navigation |
| `ThreadListPrimitive.New` | `button` | `data-active` and `aria-current` while the draft is open |
| `ThreadListPrimitive.Items` | none | Children render function; `archived` for the archived rows |
| `ThreadListPrimitive.ItemByIndex` | none | One row: `index` into `threadIds`, `archived`, `components={{ ThreadListItem }}` |
| `ThreadListPrimitive.LoadMore` | `button` | Disabled while loading and when there are no more pages |
| `ThreadListItemPrimitive.Root` | `div` | `data-active` and `aria-current` on the open thread |
| `ThreadListItemPrimitive.Trigger` | `button` | Opens the thread |
| `ThreadListItemPrimitive.Title` | none | Text only, with `fallback`. Wrap it to style it. |
| `ThreadListItemPrimitive.Archive`, `Unarchive`, `Delete` | `button` | `Unarchive` is disabled when the backend cannot do it. The other two do not check. |
| `ThreadListItemMorePrimitive.Root`, `Trigger`, `Content`, `Item`, `Separator` | Radix dropdown menu | `Content` renders in a portal |

`asChild` on an action and a menu `Item` as its child merges both into one element, which gets the action from the first and the menu behavior from the second.

There is no confirmation built into `Delete`. Call `event.preventDefault()` in its `onClick` to stop the action, then run `aui.threadListItem.delete()` after your dialog.

## Groups and search

Compute the order outside the selector and render with `ItemByIndex`, which needs the index in `threadIds`:

```tsx title="components/grouped-conversations.tsx"
import { ThreadListPrimitive, useAuiState } from "@assistant-ui/react";
import { useMemo, useState } from "react";
import { ConversationRow } from "@/components/conversations";

const components = { ThreadListItem: ConversationRow };

export function GroupedConversations() {
  const [query, setQuery] = useState("");
  const threadIds = useAuiState((s) => s.threads.threadIds);
  const threadItems = useAuiState((s) => s.threads.threadItems);

  const groups = useMemo(() => {
    const items = new Map(threadItems.map((item) => [item.id, item]));
    const rows = threadIds
      .map((id, index) => ({ id, index, item: items.get(id) }))
      .filter(({ item }) =>
        (item?.title ?? "New chat").toLowerCase().includes(query.toLowerCase()),
      );
    return [
      { label: "Pinned", rows: rows.filter((r) => r.item?.custom?.pinned) },
      { label: "Recent", rows: rows.filter((r) => !r.item?.custom?.pinned) },
    ];
  }, [threadIds, threadItems, query]);

  return (
    <ThreadListPrimitive.Root>
      <input
        type="search"
        aria-label="Search conversations"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {groups.map(
        ({ label, rows }) =>
          rows.length > 0 && (
            <section key={label} aria-label={label}>
              <h2>{label}</h2>
              {rows.map(({ id, index }) => (
                <ThreadListPrimitive.ItemByIndex
                  key={id}
                  index={index}
                  components={components}
                />
              ))}
            </section>
          ),
      )}
    </ThreadListPrimitive.Root>
  );
}
```

- Go through `threadIds`. `threadItems` also holds the draft and the archived threads.
- This searches titles on the pages that are loaded. To search everything or the message text, query your server and open a result with `aui.threads.switchToThread(remoteId)`, which fetches a thread that is not in the list.
- For groups by day, use `item.lastMessageAt`. It exists only if the backend returns it, and is missing on a thread started in this session until the next `reload()`.

## Rename in the row

```tsx title="components/rename-row.tsx"
import { useAui, useAuiState } from "@assistant-ui/react";
import { useState } from "react";

export function RenameRow({ onDone }: { onDone: () => void }) {
  const aui = useAui();
  const title = useAuiState((s) => s.threadListItem.title) ?? "";
  const [value, setValue] = useState(title);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const next = value.trim();
        if (next && next !== title) aui.threadListItem.rename(next);
        onDone();
      }}
    >
      <input
        autoFocus
        aria-label="Rename conversation"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone();
        }}
      />
    </form>
  );
}
```

Show it in place of `Trigger` inside the row's `Root`.

## Load more while scrolling

```tsx title="components/load-more-on-scroll.tsx"
import { useAui, useAuiState } from "@assistant-ui/react";
import { useEffect, useRef } from "react";

export function LoadMoreOnScroll() {
  const aui = useAui();
  const ref = useRef<HTMLDivElement>(null);
  const hasMore = useAuiState((s) => s.threads.hasMore);
  const loaded = useAuiState((s) => s.threads.threadItems.length);

  useEffect(() => {
    if (!hasMore || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void aui.threads.loadMore();
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [aui, hasMore, loaded]);

  return hasMore ? <div ref={ref} className="h-8" /> : null;
}
```

Place it after the rows. Observing again whenever `loaded` changes fetches further pages until the list fills the sidebar. Do not make the effect depend on `isLoadingMore`: a page that fails while the element is visible would then be requested over and over.

## Keyboard and accessibility

- Every row trigger is a button and a tab stop. Up and Down move between rows, Right moves to the row's menu button. This needs `ThreadListPrimitive.Root` around the rows and `ThreadListItemPrimitive.Root` around each row.
- `sharedFocusGroup` on the menu makes Right open it and Left or Escape close it and return to the button. It also makes the menu non-modal. Leave it out for a normal modal menu.
- Style the open row through `data-active` and focus through `has-focus-visible`, and give icon-only buttons an `aria-label`.
