# react-o11y

`@assistant-ui/react-o11y` renders spans as a collapsible tree or a timeline. It is unstyled, does not collect or fetch anything, and does not read spans from the chat runtime: you pass an array. The package is experimental, and its API can change in any release.

For the timing of one chat message, `TraceWaterfall` is simpler: a styled element that takes a flat list. See [its page](https://www.assistant-ui.com/elements/trace-waterfall).

## A trace tree with a timeline

```bash
npm install @assistant-ui/react-o11y
```

```tsx title="components/trace-view.tsx"
"use client";

import { AuiConfig, AuiProvider } from "@assistant-ui/react";
import {
  SpanPrimitive,
  SpanResource,
  type SpanData,
} from "@assistant-ui/react-o11y";

function SpanRow() {
  return (
    <SpanPrimitive.Root className="grid grid-cols-[16rem_1fr] items-center py-1">
      <SpanPrimitive.Indent className="flex items-center gap-2">
        <SpanPrimitive.CollapseToggle
          aria-label="Show or hide child spans"
          className="size-4 data-[collapsed=false]:rotate-90"
        >
          ▸
        </SpanPrimitive.CollapseToggle>
        <SpanPrimitive.Name className="truncate text-sm" />
        <SpanPrimitive.TypeBadge className="text-muted-foreground text-xs" />
      </SpanPrimitive.Indent>
      <div className="relative h-5">
        <SpanPrimitive.TimelineBar className="bg-primary/60 h-5 rounded [--span-timeline-min-width:2px] data-[span-status=failed]:bg-red-500" />
      </div>
    </SpanPrimitive.Root>
  );
}

export function TraceView({ spans }: { spans: SpanData[] }) {
  const config = AuiConfig({ span: SpanResource({ spans }) });

  return (
    <AuiProvider extends={null} config={config}>
      <SpanPrimitive.Timeline>
        <SpanPrimitive.Children components={{ Span: SpanRow }} />
      </SpanPrimitive.Timeline>
    </AuiProvider>
  );
}
```

`extends={null}` keeps the trace view separate from the chat around it. For a tree without bars, leave out `Timeline` and `TimelineBar`.

## Span data

| `SpanData` field | Type |
| --- | --- |
| `id`, `name`, `type` | `string`. `type` is any label, such as `llm` or `tool`. |
| `parentSpanId` | `string` or `null` for a root |
| `status` | `"running"`, `"completed"`, `"failed"` or `"skipped"` |
| `startedAt` | Milliseconds |
| `endedAt`, `latencyMs` | Milliseconds, or `null` while running |

`startedAt` can be a timestamp or an offset from the start of the run, as long as all spans use the same one. A span whose parent is not in the list becomes a root. Pass a new array when spans change, and the same array when they do not, since the tree is rebuilt for each new one.

## Spans from Assistant Cloud

The project API returns a run with its spans. Fetch it on the server, because it needs the API key, and check that the viewer may see the run:

```ts title="lib/run-spans.ts"
import type { SpanData } from "@assistant-ui/react-o11y";

type CloudSpan = {
  id: string;
  parent_span_id: string | null;
  name: string | null;
  type: string | null;
  start_ms: number | null;
  end_ms: number | null;
  error_type: string | null;
};

export async function getRunSpans(runId: string): Promise<SpanData[]> {
  const response = await fetch(
    `https://backend.assistant-api.com/v1/projects/runs/${encodeURIComponent(runId)}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.ASSISTANT_API_KEY}`,
        "Aui-User-Id": "trace-viewer",
        "Aui-Workspace-Id": "trace-viewer",
      },
    },
  );
  if (!response.ok) throw new Error(`Cloud answered ${response.status}`);

  const { spans }: { spans: CloudSpan[] } = await response.json();
  return spans.map((span) => {
    const startedAt = span.start_ms ?? 0;
    const endedAt = span.end_ms ?? startedAt;
    return {
      id: span.id,
      parentSpanId: span.parent_span_id,
      name: span.name ?? "span",
      type: span.type ?? "span",
      status: span.error_type ? "failed" : "completed",
      startedAt,
      endedAt,
      latencyMs: endedAt - startedAt,
    };
  });
}
```

A finished run has no open spans, so the code treats a missing end as the start.

## Parts

| Part | Renders | Notes |
| --- | --- | --- |
| `SpanPrimitive.Children` | One row per visible span | `components={{ Span }}` with a stable component, or a render function that receives `{ span }` |
| `SpanPrimitive.Root` | `div` | `data-span-id`, `data-span-status`, `data-span-type`, `data-span-depth`, `data-collapsed` |
| `SpanPrimitive.Indent` | `div` | Left padding `baseIndent` (8) plus depth times `indentPerLevel` (12) |
| `SpanPrimitive.CollapseToggle` | `button` | Only for spans with children. Has no label of its own; pass `aria-label`. |
| `SpanPrimitive.StatusIndicator` | Empty `span` | `data-span-status`, for a dot or an icon |
| `SpanPrimitive.TypeBadge`, `SpanPrimitive.Name` | `span` | Show `type` and `name` unless you pass children |
| `SpanPrimitive.Timeline` | `div` | Sets the time range for the bars inside. Takes `timeRange` and `paddingEnd`, a share of the duration. |
| `SpanPrimitive.TimelineBar` | `div`, positioned absolutely | Needs a `relative` parent with a height. `data-span-running` while the span is open. Takes `now`. |
| `SpanPrimitive.ChildByIndex` | One row | For virtualized lists: `index` and `components={{ Span }}` |

Inside a row, `useAuiState((s) => s.span)` returns the span with `depth`, `hasChildren` and `isCollapsed`.

## Gotchas

- **Rows are flat.** `Children` lists every visible span in order, children included. A second `Children` inside a row renders nothing.
- **Bars are drawn in the wrong place.** They are positioned against the nearest `relative` ancestor. Give the cell that holds the bar `relative` and a height.
- **A running bar does not move.** Without `now` it ends at the edge of the range. Update a timestamp in an effect and pass it as `now`.
- **Hydration mismatch with running spans.** While a span is open, the default range ends at the current time, which differs between server and browser. Pass `timeRange` to `Timeline` when you render running spans on the server.

Full reference: [react-o11y](https://www.assistant-ui.com/docs/utilities/react-o11y).
