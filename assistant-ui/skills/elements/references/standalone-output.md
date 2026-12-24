# Structured output elements

Props-driven elements for results: tables, charts, media, diagrams and reports. Shared rules, including how to render one from a tool call, are in [standalone-elements.md](./standalone-elements.md).

When the model itself should pick and combine components, use [generative-ui](../../generative-ui/SKILL.md) instead of one tool per element.

Contents: [Data](#data), [Media and previews](#media-and-previews), [Diagrams and math](#diagrams-and-math), [Reports](#reports)

## Data

### `elements-data-table`

```tsx
import { DataTable } from "@/components/assistant-ui/elements/data-table";

<DataTable
  columns={[
    { key: "name", label: "Region", priority: "primary" },
    {
      key: "revenue",
      label: "Revenue",
      align: "end",
      sortable: true,
      format: { kind: "currency", currency: "USD" },
    },
    { key: "growth", label: "Growth", format: { kind: "delta", unit: "%" } },
  ]}
  rows={[{ name: "EMEA", revenue: 412000, growth: 8.1 }]}
  rowKey="name"
/>;
```

Pass raw values and let `format` render them. Its `kind` is `"text"`, `"number"`, `"currency"`, `"percent"`, `"delta"`, `"date"`, `"boolean"`, `"link"`, `"badge"` or `"list"`. Sorting is internal; pass `sort` and `onSortChange` to control it. Set `relativeTo` when a relative date must render the same on server and client.

### `elements-chart`

```tsx
import { Chart } from "@/components/assistant-ui/elements/chart";

<Chart
  label="p95 latency"
  value="212 ms"
  delta="-14%"
  upIsGood={false}
  points={[260, 251, 240, 212]}
  visibleCount={4}
  variant="line"
/>;
```

One series with no axes. `value` and `delta` are finished strings. `upIsGood={false}` colors a fall green. Install a chart library for axes, tooltips or several series.

### `elements-number-ticker`

```tsx
import { NumberTicker } from "@/components/assistant-ui/elements/number-ticker";

<NumberTicker value={12840} label="rows scanned" />;
```

For an inline animated number with `format`, `prefix` and `suffix`, install `number-roll`.

### `elements-activity-graph`

```tsx
import { ActivityGraph } from "@/components/assistant-ui/elements/activity-graph";

<ActivityGraph
  data={[{ date: "2026-11-03", count: 4 }]}
  start="2026-07-01"
  end="2026-12-31"
  title="Agent runs"
  total="312 runs"
/>;
```

For month labels, a legend and a tooltip use the `heat-graph` item; see [utilities](./utilities.md).

## Media and previews

### `elements-media-player`

```tsx
import {
  AudioPlayer,
  VideoPlayer,
} from "@/components/assistant-ui/elements/media-player";

<>
  <AudioPlayer src="/clips/intro.mp3" title="Intro" />
  <VideoPlayer
    src="https://cdn.example.com/demo.mp4"
    ratio="16:9"
    mediaOrigins={["https://cdn.example.com"]}
  />
</>;
```

Media from an origin that is not in `mediaOrigins` loads only when the user presses play, and its poster or artwork is not shown.

### `elements-artifact-card`

```tsx
import { ArtifactCard } from "@/components/assistant-ui/elements/artifact-card";

<ArtifactCard
  title="Launch plan"
  meta="Document · v3"
  generating
  words={418}
/>;
```

`words` shows only while `generating`. The card has no open handler of its own; pass `onClick`, or wrap it in a button so the keyboard works.

### `elements-web-preview`

```tsx
import { WebPreview } from "@/components/assistant-ui/elements/web-preview";

<WebPreview
  origin="preview.example.com"
  loading={loading}
  onReload={reload}
  onOpenExternal={openInNewTab}
>
  <iframe
    title="Preview"
    src="https://preview.example.com"
    sandbox="allow-scripts"
  />
</WebPreview>;
```

It draws the browser frame and isolates nothing. Sandbox the child yourself, or render model HTML with `safe-content-frame`; see [utilities](./utilities.md).

## Diagrams and math

### `elements-diagram`

```tsx
import { Diagram } from "@/components/assistant-ui/elements/diagram";

<Diagram
  title="Checkout flow"
  zoom={zoom}
  onZoomIn={zoomIn}
  onZoomOut={zoomOut}
  onReset={resetZoom}
>
  {graphic}
</Diagram>;
```

A frame with zoom buttons. `zoom` is applied as a CSS scale without limits, so clamp it yourself.

### `elements-mermaid-diagram`

```tsx
import { MermaidDiagram } from "@/components/assistant-ui/elements/mermaid-diagram";

<MermaidDiagram code={"graph TD; A-->B"} streaming={false} />;
```

While `streaming` is true it shows a skeleton. For Mermaid fences inside messages use the `mermaid-diagram` item; see [markdown](../../markdown/SKILL.md).

### `elements-flow-graph`

```tsx
import { FlowGraph } from "@/components/assistant-ui/elements/flow-graph";

<FlowGraph
  nodes={[
    { id: "plan", label: "Plan", column: 0, row: 0, state: "done" },
    { id: "build", label: "Build", column: 1, row: 0, state: "active" },
  ]}
  edges={[{ from: "plan", to: "build" }]}
  visibleCount={2}
/>;
```

There is no automatic layout: every node needs its own `column` and `row`.

### `elements-math-block`

```tsx
import {
  Frac,
  MathBlock,
  Sup,
} from "@/components/assistant-ui/elements/math-block";

<MathBlock
  label="Area"
  steps={[
    {
      expression: (
        <>
          A = <Frac over="πd²" under="4" /> = πr<Sup>2</Sup>
        </>
      ),
    },
  ]}
  visibleSteps={1}
/>;
```

Expressions are JSX, not LaTeX. For LaTeX in messages see [markdown](../../markdown/SKILL.md).

## Reports

### `elements-spec-sheet`

```tsx
import { SpecSheet } from "@/components/assistant-ui/elements/spec-sheet";

<SpecSheet
  title="Order 4211"
  rows={[
    { label: "status", value: "shipped", emphasis: true },
    { label: "carrier", value: "DHL" },
  ]}
  visibleCount={2}
/>;
```

`label` is the React key, so keep labels unique.

### `elements-comparison-card`

```tsx
import { ComparisonCard } from "@/components/assistant-ui/elements/comparison-card";

<ComparisonCard
  traitLabels={["SSO", "Region"]}
  options={[
    { id: "pro", name: "Pro", headline: "$20 a seat", traits: [false, "US"] },
    {
      id: "ent",
      name: "Enterprise",
      headline: "Custom",
      traits: ["Yes", "EU"],
    },
  ]}
  recommendedId="ent"
  reason="Only Enterprise has SSO."
/>;
```

`traits` lines up with `traitLabels` by position. `false` renders as absent.

### `elements-timeline`

```tsx
import { Timeline } from "@/components/assistant-ui/elements/timeline";

<Timeline
  events={[
    { id: "1", when: "past", time: "09:00", title: "Deploy started" },
    { id: "2", when: "now", time: "09:12", title: "Canary at 10%" },
  ]}
  visibleCount={2}
/>;
```

You decide `when` (`"past"`, `"now"` or `"future"`); it is not derived from `time`.

### `elements-job-progress`

```tsx
import { JobProgress } from "@/components/assistant-ui/elements/job-progress";

<JobProgress
  title="Import contacts"
  stages={[
    { name: "upload", weight: 1 },
    { name: "match", weight: 3 },
  ]}
  stageIndex={1}
  stageProgress={0.4}
  eta="about 2 min"
  onCancel={cancelJob}
/>;
```

`stageProgress` is 0 to 1 within the current stage. Pass `outcome={{ status: "success" }}` (or `"partial"`, `"failed"`, `"cancelled"`) to turn it into a receipt.

### `elements-score-breakdown`

```tsx
import { ScoreBreakdown } from "@/components/assistant-ui/elements/score-breakdown";

<ScoreBreakdown
  verdict="Strong"
  total={8.2}
  outOf={10}
  criteria={[{ label: "Accuracy", score: 9, weight: 2 }]}
  visibleCount={1}
/>;
```

`weight` is only displayed. Compute `total` yourself.
