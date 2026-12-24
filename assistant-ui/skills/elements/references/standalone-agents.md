# Agent elements

Props-driven elements for plans, delegated work, decisions, traces and budgets. Shared rules, including how to answer an approval from a tool call, are in [standalone-elements.md](./standalone-elements.md).

If subagents run as nested tool calls in the thread, start with the runtime-connected `task-card` and `agent-status` items in [aui-elements.md](./aui-elements.md#tasks-and-subagents), which read state, timing and transcripts for you.

Contents: [Plans and work](#plans-and-work), [Decisions](#decisions), [Agents and runs](#agents-and-runs), [Traces and budgets](#traces-and-budgets)

## Plans and work

### `elements-agent-plan`

```tsx
import { AgentPlan } from "@/components/assistant-ui/elements/agent-plan";

<AgentPlan
  title="Release"
  steps={[
    "Read the changelog",
    { label: "Tag the release", description: "Creates v2.4.0" },
  ]}
  activeIndex={1}
/>;
```

A fixed list worked through in order: everything before `activeIndex` reads as done. When the list changes during the run, or a step can fail, use `elements-todo-list`.

### `elements-todo-list`

```tsx
import { TodoList } from "@/components/assistant-ui/elements/todo-list";

<TodoList
  items={[
    { id: "1", text: "Add the column", status: "done" },
    { id: "2", text: "Backfill rows", status: "active" },
    { id: "3", text: "Drop the old column", status: "pending" },
  ]}
  revision={2}
/>;
```

Keep `id` stable between revisions or every row animates in again. `reason` shows on failed rows. Cancelled rows are left out of the count.

### `elements-subagent-list`

```tsx
import { SubagentList } from "@/components/assistant-ui/elements/subagent-list";

<SubagentList
  agents={[
    { name: "Map the runtime", model: "fast" },
    { name: "Write tests", model: "large" },
  ]}
  completedCount={1}
  progress={[100, 40]}
  showSummary={false}
  summaryAgent={{ name: "Merge findings", model: "large" }}
/>;
```

`completedCount` marks agents done from the front of the list, so it only fits workers that finish in order. For any other order render one `elements-task-card` per worker.

### `elements-task-card`

```tsx
import { TaskCard } from "@/components/assistant-ui/elements/task-card";

<TaskCard
  label="Fix composer types"
  meta="large"
  state="working"
  elapsed="42s"
  result={summary}
>
  {transcript}
</TaskCard>;
```

`children` is the transcript behind the disclosure; `actions` and `result` are always visible. It manages its own open state unless you pass `open`, and then it also needs `onOpenChange`. `state` is `"working"`, `"waiting"`, `"done"`, `"failed"` or `"cancelled"`.

### `elements-agent-status`

```tsx
import { AgentStatus } from "@/components/assistant-ui/elements/agent-status";

<AgentStatus state="working" label="Running tests" elapsed="1m 04s" />;
```

`state` is `"working"`, `"waiting"`, `"done"` or `"failed"`.

## Decisions

### `elements-approval-card`

```tsx
import { ApprovalCard } from "@/components/assistant-ui/elements/approval-card";

<ApprovalCard
  state={state}
  title="Delete 12 conversations"
  subtitle="This cannot be undone"
  variant="destructive"
  details={[{ label: "Files", value: "38" }]}
  onAllowOnce={allow}
  onDeny={deny}
/>;
```

`state` is `"request"`, `"running"`, `"done"` or `"denied"`. Only the buttons whose callbacks you pass appear. `command` adds a monospace panel.

### `elements-option-list`

```tsx
import { OptionList } from "@/components/assistant-ui/elements/option-list";

<OptionList
  options={[
    { id: "pg", label: "Postgres" },
    { id: "sqlite", label: "SQLite", description: "No server" },
  ]}
  onConfirm={(ids) => saveChoice(ids)}
/>;
```

`onConfirm` always receives an array. A single selection commits on the first click; `selectionMode="multiple"` adds a confirm button with `minSelections` and `maxSelections`. Return a promise and a rejection reopens the list. Pass `choice` to render an answered question again after a reload.

### `elements-question-flow`

```tsx
import { QuestionFlow } from "@/components/assistant-ui/elements/question-flow";

<QuestionFlow
  steps={[
    {
      id: "db",
      question: "Which database?",
      options: [
        { id: "pg", label: "Postgres" },
        { id: "sqlite", label: "SQLite" },
      ],
    },
  ]}
  onComplete={(answers) => saveAnswers(answers)}
/>;
```

`answers` maps each step id to an array of option ids. `choice` works as in `OptionList`.

### `elements-recommendation-card`

```tsx
import { RecommendationCard } from "@/components/assistant-ui/elements/recommendation-card";

<RecommendationCard
  state={state}
  question="Move the cron job to a queue?"
  confidenceLabel="High confidence"
  acceptedLabel="Queued the change"
  onAccept={accept}
  onAlternatives={showAlternatives}
>
  It fails when two runs overlap.
</RecommendationCard>;
```

`state` is `"idle"` or `"accepted"`. The confidence bars are fixed; only the label changes.

## Agents and runs

### `elements-agent-card`

```tsx
import { AgentCard } from "@/components/assistant-ui/elements/agent-card";

<AgentCard
  name="Billing agent"
  description="Answers invoice questions."
  provider="Acme"
  version="1.4"
  model="large"
  endpoint="https://agents.example.com/billing"
  skills={[{ name: "refunds", description: "Issues refunds" }]}
  connected={false}
  onConnect={connect}
/>;
```

`version` is printed after a `v`, so pass it without one.

### `elements-agent-handoff`

```tsx
import { AgentHandoff } from "@/components/assistant-ui/elements/agent-handoff";

<AgentHandoff
  from="Triage"
  to="Billing"
  reason="The question is about an invoice."
  carried={["Order 4211"]}
  settled
/>;
```

### `elements-background-inbox`

```tsx
import { BackgroundInbox } from "@/components/assistant-ui/elements/background-inbox";

<BackgroundInbox
  runs={[{ id: "r1", title: "Nightly audit", state: "ready", elapsed: "12m" }]}
  onCollect={openRun}
/>;
```

Rows in the `"ready"` and `"failed"` states are clickable, `"running"` rows are not.

### `elements-checkpoint-history`

```tsx
import { CheckpointHistory } from "@/components/assistant-ui/elements/checkpoint-history";

<CheckpointHistory
  checkpoints={[{ id: "c1", label: "Before refactor", at: "10:20", files: 4 }]}
  currentId="c1"
  onRestore={restore}
/>;
```

### `elements-schedule-card`

```tsx
import { ScheduleCard } from "@/components/assistant-ui/elements/schedule-card";

<ScheduleCard
  name="Weekly digest"
  cadence="Every Monday at 09:00"
  nextRun="in 3 days"
  enabled={enabled}
  history={[{ id: "1", at: "Dec 14", ok: true }]}
  onToggle={toggle}
/>;
```

## Traces and budgets

### `elements-trace-waterfall`

```tsx
import { TraceWaterfall } from "@/components/assistant-ui/elements/trace-waterfall";

<TraceWaterfall
  spans={[
    {
      id: "1",
      name: "chat",
      depth: 0,
      startMs: 0,
      durationMs: 1800,
      status: "completed",
    },
    {
      id: "2",
      name: "search",
      depth: 1,
      startMs: 200,
      durationMs: 640,
      status: "completed",
    },
  ]}
  totalMs={1800}
  visibleCount={2}
/>;
```

`startMs` is relative to the start of the run. Rows appear in array order. For live spans see [observability](../../observability/SKILL.md), and for a coding agent's log use the trajectory transcript in [utilities](./utilities.md).

### `elements-cost-meter`

```tsx
import { CostMeter } from "@/components/assistant-ui/elements/cost-meter";

<CostMeter
  runCost="$0.04"
  sessionCost="$1.20"
  lines={[
    {
      model: "large",
      inputTokens: 12400,
      outputTokens: 900,
      cost: "$0.04",
      share: 1,
    },
  ]}
/>;
```

Costs are finished strings. `share` is a fraction from 0 to 1, and you make the shares add up.

### `elements-quota-banner`

```tsx
import { QuotaBanner } from "@/components/assistant-ui/elements/quota-banner";

<QuotaBanner
  used={92}
  limit={100}
  unit="messages"
  resetsIn="4h"
  upgradeLabel="Upgrade"
  onUpgrade={upgrade}
/>;
```
