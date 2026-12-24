# Utilities

Four packages that work with or without a chat. None of them needs an assistant-ui runtime.

| Package | Use it for |
| --- | --- |
| [`tw-shimmer`](#tw-shimmer) | A shimmering text label or skeleton in Tailwind CSS v4 |
| [`heat-graph`](#heat-graph) | A calendar heat map of activity per day |
| [`safe-content-frame`](#safe-content-frame) | Showing HTML or a PDF you do not trust, such as a page a model wrote |
| [`@assistant-ui/trajectory`](#coding-agent-transcripts) | Reading and drawing the log of a coding agent run |

## tw-shimmer

A CSS-only Tailwind plugin. The elements install it for you, because `elements-surfaces` adds the import. On its own:

```bash
npm install tw-shimmer
```

```css
@import "tailwindcss";
@import "tw-shimmer";
```

```tsx
<>
  <span className="shimmer text-foreground/60">Reading files</span>

  <div className="shimmer-container space-y-2">
    <div className="shimmer shimmer-bg bg-muted h-4 w-full rounded" />
    <div className="shimmer shimmer-bg bg-muted h-4 w-3/4 rounded" />
  </div>
</>;
```

- **Text:** use `shimmer` with a partly transparent text color. At full opacity the highlight is hard to see.
- **Skeletons:** `shimmer-bg` works only together with `shimmer` and a `bg-*` class.
- `shimmer-container` on the parent sizes the sweep to the container, so all rows move together. It sets `container-type: inline-size`, so do not put it on an element that should shrink to its content.
- Keep icons outside the element with `shimmer`. Browsers that support `-webkit-mask-clip: text` clip everything in it to the text's shape, so an icon disappears.
- Text holds still under reduced motion. `shimmer-bg` does not, so add `motion-reduce:animate-none`.

| Utility | Default for text | Default for `shimmer-bg` |
| --- | --- | --- |
| `shimmer-speed-<px per second>` | 200 | 1000 |
| `shimmer-spread-<px>` | `calc(4ch + 80px)` | 480 |
| `shimmer-angle-<degrees>` | 15 | 15 |
| `shimmer-repeat-delay-<ms>` | 100 | 20 |
| `shimmer-duration-<ms>` | from speed | from speed |
| `shimmer-color-<tailwind color>` | automatic | automatic |
| `shimmer-invert` | darker highlight | no effect |

Set them on a parent to change every shimmer inside. Avoid angles near 90 degrees, where the gradient becomes unbounded. All options are in the [docs](https://www.assistant-ui.com/docs/utilities/tw-shimmer).

## heat-graph

For the finished look, install the element and pass the data:

```bash
npx shadcn@latest add @assistant-ui/heat-graph
```

```tsx
import { HeatGraph } from "@/components/assistant-ui/elements/heat-graph";

<HeatGraph data={[{ date: "2026-12-01", count: 7 }]} />;
```

It shows the last year with month and weekday labels, a legend and a tooltip, and `data` is its only prop. For a shorter range with a title use `elements-activity-graph`. To control everything, build on the unstyled `heat-graph` package:

```tsx title="components/activity.tsx"
"use client";

import * as HeatGraph from "heat-graph";

const COLORS = ["#ebedf0", "#c6d7f9", "#8fb0f3", "#5888e8", "#2563eb"];

export function Activity({ data }: { data: HeatGraph.DataPoint[] }) {
  return (
    <HeatGraph.Root
      data={data}
      start="2026-07-01"
      end="2026-12-31"
      weekStart="monday"
      colorScale={COLORS}
    >
      <HeatGraph.Grid className="gap-[3px]">
        {() => <HeatGraph.Cell className="aspect-square rounded-sm" />}
      </HeatGraph.Grid>
      <HeatGraph.Tooltip className="rounded bg-black px-2 py-1 text-xs text-white">
        {({ cell }) => `${cell.count} on ${cell.date.toLocaleDateString()}`}
      </HeatGraph.Tooltip>
    </HeatGraph.Root>
  );
}
```

- `colorScale` has one color per level, starting with the empty day. The default is five levels scaled to the largest count; `classify={HeatGraph.autoLevels(7)}` changes the number, or pass your own `(counts) => (count) => level`.
- For Tailwind classes instead of colors, leave `colorScale` out and style by `cell.level`: the `Grid` render function receives `{ cell }`.
- `Grid`, `MonthLabels`, `DayLabels`, `Legend` and `Tooltip` take a render function, not elements.
- Without `end` the range stops today, and without `start` it begins a year before `end`.

Parts and types are in the [docs](https://www.assistant-ui.com/docs/utilities/heat-graph).

## safe-content-frame

It renders the content in an iframe on a separate origin that differs per render, so scripts inside run but cannot reach your cookies, storage or page. It is plain JavaScript with no React component:

```tsx title="components/html-preview.tsx"
"use client";

import { useEffect, useRef, useState } from "react";
import { type RenderedFrame, SafeContentFrame } from "safe-content-frame";

const frames = new SafeContentFrame("my-app");

export function HtmlPreview({ html }: { html: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const abort = new AbortController();
    let frame: RenderedFrame | undefined;
    const render = async () => {
      frame = await frames.renderHtml(html, container, {
        signal: abort.signal,
      });
      await frame.fullyLoadedPromiseWithTimeout(10_000);
    };
    setFailed(false);
    render().catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });

    return () => {
      abort.abort();
      frame?.dispose();
    };
  }, [html]);

  return (
    <>
      <div ref={containerRef} className="h-96 w-full" />
      {failed && <p role="alert">The preview did not load.</p>}
    </>
  );
}
```

- Give the container a height. The iframe fills it and does not resize to its content.
- Each render creates a new iframe, so wait until the HTML is complete instead of rendering every streamed chunk.
- The frame loads a small page from `scf.auiusercontent.com` and receives your content by `postMessage`. If your app sets a Content Security Policy, allow `https://*.scf.auiusercontent.com` in `frame-src`.
- `renderPdf(bytes, container)` takes a `Uint8Array`, and `renderRaw(content, mimeType, container)` takes any type.
- `sandbox` adds permissions such as `"allow-popups"` or `"allow-forms"`. `allow-scripts` and `allow-same-origin` are always on; the second refers to the isolated origin, not yours.
- `rendered.sendMessage(data)` posts to the frame. When you listen for replies, check that `event.origin` equals `rendered.origin`.

Do not reach for it when something else already isolates the content: [MCP Apps](../../tools/references/mcp-apps.md) run inside such a frame, and for interactive widgets that a model writes use [generative-frame](../../generative-ui/references/generative-frame.md).

## Coding agent transcripts

`@assistant-ui/trajectory` turns a recorded run of Claude Code, Codex, Antigravity or OpenCode into a document, and draws it as a transcript with diffs, shell output and nested subagents. It is for viewing logs. A live chat with an agent is a runtime and a `Thread`.

```bash
npx shadcn@latest add @assistant-ui/trajectory-ui-transcript
```

The item installs the package and a file that re-exports its component, so the code stays in `node_modules` and you update it like any package. Tailwind does not scan `node_modules`, so add the package to your stylesheet, with the path relative to that file. Without this line the transcript has no styles:

```css
@source "../node_modules/@assistant-ui/trajectory/dist";
```

Convert on the server, so that the browser loads neither the converter nor the highlighter:

```tsx title="app/runs/page.tsx"
import { readFile } from "node:fs/promises";
import { claudeCode } from "@assistant-ui/trajectory/convert";
import { highlight, toTree } from "@assistant-ui/trajectory/tree";
import { TrajectoryTranscript } from "@/components/assistant-ui/trajectory-ui/transcript";

export default async function RunPage() {
  // Keys are paths inside the agent's store: <project>/<session id>.jsonl
  const path = "my-project/0bc1a0a5-b703-477f-a807-add7d2e4a1c2.jsonl";
  const log = await readFile(`logs/${path}`, "utf8");
  const tree = toTree(claudeCode.convert(new Map([[path, log]])));

  return (
    <TrajectoryTranscript
      tree={tree && (await highlight(tree))}
      className="h-dvh"
    />
  );
}
```

| Source | How to get a document |
| --- | --- |
| Claude Code, Antigravity | `claudeCode.convert(files)`, `antigravity.convert(files)` from `/convert`. Put subagent logs in the same map |
| Codex | `codex.convert(files)` from `/convert` |
| OpenCode | `fromOpenCode(JSON.parse(text))` with the output of `opencode session export <id>` |
| A `trajectory-v1` or ATIF v2 file | `parseTrajectory(text)` from the package root. It throws on an event stream document |

- Give the transcript a height such as `h-dvh`; it scrolls inside.
- In a client component pass `document={...}` instead of `tree`. That loads the converter and Shiki in the browser.
- To follow a run while it is being written, use `followTrajectory` from `/stream`. The [package README](https://www.npmjs.com/package/@assistant-ui/trajectory) has the recipe.
