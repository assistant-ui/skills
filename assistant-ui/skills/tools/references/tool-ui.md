# Tool UI

The renderer half of a toolkit entry: what `render` receives, how to branch on it, and which renderer runs. For renderers that ask the user something, continue in [human-in-loop.md](./human-in-loop.md).

- [Props](#props)
- [Branch on status, result and isError](#branch-on-status-result-and-iserror)
- [renderText](#rendertext)
- [Streaming arguments](#streaming-arguments)
- [Interim results](#interim-results)
- [Which renderer runs](#which-renderer-runs)
- [Renderers that need props or state](#renderers-that-need-props-or-state)
- [Data parts](#data-parts)
- [Gotchas](#gotchas)

## Props

`render` is a React component and may use hooks. Type a standalone one with `ToolCallMessagePartComponent<Args, Result>`.

| Prop | Meaning |
| --- | --- |
| `args`, `argsText` | The arguments as an object and as raw JSON. Both are partial while the model writes them, so any field can be missing |
| `result` | The tool's result, or an interim value while `isPreliminary` is set |
| `isError` | The result is an error |
| `status` | See below |
| `toolName`, `toolCallId` | The name the model used and the id of this call |
| `artifact` | UI-only data attached to a result |
| `interrupt`, `resume` | A paused `human()` request and its answer |
| `approval`, `respondToApproval` | A server-side approval request and its answer |
| `addResult` | Completes the call with a result from the UI |
| `messages` | A sub-agent's messages, see [multi-agent.md](./multi-agent.md) |

## Branch on status, result and isError

A call without a final result takes the status of its message. A call with a final result is always `complete`, also when that result is an error.

| `status.type` | Meaning |
| --- | --- |
| `running` | Arguments are streaming, the tool is executing, or an interim result is showing |
| `requires-action` | The message waits for the user. Check `interrupt` or `approval` to know whether this call is the one waiting |
| `complete` | There is a final result, or the message completed without one |
| `incomplete` | The run ended first. `status.reason` is `"cancelled"`, `"error"`, `"length"`, `"content-filter"`, `"tool-calls"` or `"other"` |

So a tool fails in two ways: `execute` throws, which gives `complete` with `isError`, or the run stops, which gives `incomplete`. Handle both:

```tsx title="components/search-tool-ui.tsx"
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";

type SearchResult = { url: string; title: string };

export const SearchToolUI: ToolCallMessagePartComponent<
  { query: string },
  { results: SearchResult[] }
> = ({ args, result, status, isError }) => {
  if (status.type === "incomplete") {
    return <p>{status.reason === "cancelled" ? "Cancelled" : "Failed"}</p>;
  }
  if (isError) return <p>The search failed</p>;
  if (!result) return <p>Searching for {args.query ?? "…"}</p>;
  return (
    <ul>
      {result.results.map((item) => (
        <li key={item.url}>
          <a href={item.url}>{item.title}</a>
        </li>
      ))}
    </ul>
  );
};
```

## renderText

`renderText` is a one-line status instead of a component. `running` is a value or a function of `{ args }`, and `complete` is a value or a function of `{ args, result }`.

`running` covers `running` and `requires-action`. `complete` covers everything else, including cancelled and failed calls, where `result` can be `undefined`. Read it as `result?.count`, and use `render` when the text must tell success from failure. If an entry has both fields, `render` wins.

## Streaming arguments

`useToolArgsStatus` reports which arguments are final. Call it inside a tool renderer; anywhere else it throws.

```tsx title="components/chart-tool-ui.tsx"
"use client";

import {
  useToolArgsStatus,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react";
import { Chart } from "@/components/chart";

type ChartArgs = { title: string; series: number[] };

export const ChartToolUI: ToolCallMessagePartComponent<ChartArgs> = ({
  args,
}) => {
  const { argsStatus, propStatus, status } = useToolArgsStatus<ChartArgs>();

  if (argsStatus !== "complete" || status === "incomplete") {
    return (
      <p data-streaming={propStatus.title === "streaming"}>{args.title}</p>
    );
  }
  return <Chart title={args.title} data={args.series} />;
};
```

- `propStatus[key]` is `"streaming"`, `"complete"`, or missing when the field has not arrived.
- `argsStatus` covers the whole object. It turns `"complete"` when the arguments are final, which is before the tool finishes. It is also `"complete"` when the run stopped halfway, so exclude `"incomplete"` as above.
- To wait for the result instead, return `null` until `result !== undefined && !isPreliminary`. `complete` alone is not enough, because a message can finish without a result.

## Interim results

A server tool whose `execute` is an async generator sends each yielded value as a result. `isPreliminary` stays `true`, and `status.type` stays `"running"`, until the last one. Read `result` defensively while it grows.

## Which renderer runs

The first match wins:

1. The renderer registered for the tool name through `Tools({ toolkit })`. If two registrations share a name, the first one registered.
2. The MCP App renderer, for a call that carries a `ui://` app (see [mcp-apps.md](./mcp-apps.md)).
3. The fallback. In the installed `Thread` that is `ToolFallback`, which shows the arguments and result and has controls for every kind of approval.

Replace the fallback for all unregistered tools with `<Thread components={{ ToolFallback: MyToolCard }} />`. In your own message component, `part.toolUI` is the registered renderer or `null`:

```tsx title="components/assistant-parts.tsx"
import { MessagePrimitive } from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

export const AssistantParts = () => (
  <MessagePrimitive.Parts>
    {({ part }) => {
      if (part.type === "text") return <MarkdownText />;
      if (part.type === "tool-call")
        return part.toolUI ?? <ToolFallback {...part} />;
      return null;
    }}
  </MessagePrimitive.Parts>
);
```

`display: "standalone"` on the entry keeps the call out of the collapsed tool group. Set it on anything the user should see without opening the group. Human tools and MCP Apps are standalone already.

## Renderers that need props or state

A renderer from a module cannot see the props of the component that mounts the toolkit, and a new inline function on each render would remount the UI. `useInlineRender` returns a component with a stable identity that always calls your latest function. A toolkit built this way is a plain one, so it uses `type: "backend"`:

```tsx title="components/product-tools.tsx"
"use client";

import {
  AuiConfig,
  AuiProvider,
  defineToolkit,
  Tools,
  useAui,
  useInlineRender,
} from "@assistant-ui/react";
import { useMemo, type ReactNode } from "react";

export function ProductTools({
  productName,
  children,
}: {
  productName: string;
  children: ReactNode;
}) {
  const renderStock = useInlineRender<
    { productId: string },
    { quantity: number }
  >(({ result }) => (
    <p>
      {productName}: {result?.quantity ?? "…"} in stock
    </p>
  ));
  const toolkit = useMemo(
    () =>
      defineToolkit({ check_stock: { type: "backend", render: renderStock } }),
    [renderStock],
  );

  const aui = useAui();
  const config = AuiConfig({ tools: Tools({ toolkit }) });
  return (
    <AuiProvider extends={aui} config={config}>
      {children}
    </AuiProvider>
  );
}
```

The messages must render below this provider. A nested `tools` scope replaces the outer one for its subtree, so renderers from an outer `Tools` do not apply inside it. Include them in this toolkit if you need both.

## Data parts

When your backend, not the model, decides what to show, it sends a named data part and no tool call is involved. Register the renderer once inside the provider:

```tsx title="components/progress-data-ui.tsx"
"use client";

import { makeAssistantDataUI } from "@assistant-ui/react";

export const ProgressDataUI = makeAssistantDataUI<{ step: string }>({
  name: "progress",
  render: ({ data }) => <p>{data.step}</p>,
});
```

Render `<ProgressDataUI />` anywhere below `AssistantRuntimeProvider`. For the AI SDK, the part type on the wire is `data-progress`.

## Gotchas

- **The renderer crashes while streaming.** `args` fields arrive one by one. Treat every field as optional until `argsStatus` is `"complete"`.
- **A successful card shows for a failed MCP call.** MCP tools return their whole `CallToolResult`, and a tool-level error is `result.isError`, not the `isError` prop. See [mcp-server.md](./mcp-server.md).
- **An interactive card is hidden.** It sits in the collapsed tool group. Set `display: "standalone"`.
- **An iframe or chart remounts on every message update.** The renderer is created during render. Move it to module scope or use `useInlineRender`.
- **Controls stay live in old messages.** Once `result` or a settled `approval` exists, render a record of the decision instead of the buttons.
