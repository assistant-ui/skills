# Tool elements

Props-driven elements for tool calls and coding agents. Shared rules, including how to render one from a tool call, are in [standalone-elements.md](./standalone-elements.md).

Contents: [Calls](#calls), [Code and files](#code-and-files), [Permissions and servers](#permissions-and-servers)

## Calls

### `elements-tool-call`

```tsx
import { ToolCall } from "@/components/assistant-ui/elements/tool-call";

<ToolCall
  label="Searched orders"
  activeLabel="Searching orders"
  query="customer 4211"
  request={JSON.stringify(args, null, 2)}
  result={JSON.stringify(result, null, 2)}
  running={result === undefined}
  open={isOpen}
  onOpenChange={setIsOpen}
/>;
```

`request` and `result` are strings. Set `failed` for a call that threw or was denied. It takes `className` but no other `div` props.

### `elements-tool-group`

```tsx
import { ToolGroup } from "@/components/assistant-ui/elements/tool-group";

<ToolGroup
  label="Checked 2 services"
  tools={[
    {
      id: "1",
      name: "health",
      target: "api",
      state: "done",
      durationMs: 140,
    },
    { id: "2", name: "health", target: "worker", state: "running" },
  ]}
  open={isOpen}
  onOpenChange={setIsOpen}
/>;
```

`state` is `"running"`, `"done"` or `"failed"`.

### `elements-tool-timeline`

```tsx
import { ToolTimeline } from "@/components/assistant-ui/elements/tool-timeline";
import { FilePenIcon } from "lucide-react";

<ToolTimeline
  steps={[{ verb: "Edited", chip: "parser.ts", icon: FilePenIcon }]}
  visibleSteps={1}
  streaming={false}
  open={isOpen}
  onOpenChange={setIsOpen}
  restingLabel="Worked for 40s"
  activeLabel="Working"
  stats={[{ file: "parser.ts", added: 12, removed: 3 }]}
/>;
```

`icon` is the component, not an element. Pass `stats={[]}` when no files changed.

### `elements-run-activity`

```tsx
import { RunActivity } from "@/components/assistant-ui/elements/run-activity";

<RunActivity
  status="running"
  statusLabel="Working"
  durationLabel="1m 20s"
  entries={[
    { id: "1", kind: "tool", label: "Read parser.ts", content: toolView },
  ]}
  open={isOpen}
  onOpenChange={setIsOpen}
  attention={pendingApproval}
>
  {finalAnswer}
</RunActivity>;
```

`attention` and `children` stay visible when the panel is closed, so put approvals in the first and the final answer in the second. While `status` is `"running"` a closed panel shows the newest entry's `label`.

### `elements-tool-error`

```tsx
import { ToolError } from "@/components/assistant-ui/elements/tool-error";

<ToolError
  name="fetch_invoice"
  target="INV-2041"
  message="503 from billing"
  attempt={1}
  maxAttempts={3}
  retrying={false}
  onRetry={retry}
  onSkip={skip}
/>;
```

Retry is disabled once `attempt` reaches `maxAttempts`.

### `elements-computer-use`

```tsx
import { ComputerUse } from "@/components/assistant-ui/elements/computer-use";

<ComputerUse
  url="https://example.com/checkout"
  steps={[{ id: "1", action: "click", target: "Pay now", x: 62, y: 80 }]}
  activeIndex={0}
>
  {screenshot}
</ComputerUse>;
```

`x` and `y` are percentages of the frame, 0 to 100, not pixels.

## Code and files

### `elements-terminal-block`

```tsx
import { TerminalBlock } from "@/components/assistant-ui/elements/terminal-block";

<TerminalBlock
  command="pnpm test"
  lines={lines}
  visibleCount={lines.length}
  done
  exitCode={0}
  durationMs={4200}
/>;
```

`stderr` lines come after `lines` and count toward `visibleCount`, so include both lengths or the errors stay hidden. ANSI colors are parsed. `variant="ink"` gives a dark block.

### `elements-code-diff`

```tsx
import { CodeDiff } from "@/components/assistant-ui/elements/code-diff";

<CodeDiff
  filename="parser.ts"
  additions={1}
  deletions={1}
  lines={[
    { kind: "removed", text: "const depth = 1;" },
    { kind: "added", text: "const depth = 2;" },
  ]}
  cycle={0}
/>;
```

It takes parsed lines. To render a unified patch string or two file versions, install `diff-viewer` and pass `patch`, or `oldFile` and `newFile`.

### `elements-reviewable-diff`

```tsx
import { ReviewableDiff } from "@/components/assistant-ui/elements/reviewable-diff";

<ReviewableDiff
  filename="parser.ts"
  hunks={[
    {
      id: "h1",
      range: "@@ -10,2 +10,3 @@",
      decision: "pending",
      lines: [{ kind: "added", text: "return null;" }],
    },
  ]}
  onKeep={keepHunk}
  onDiscard={discardHunk}
  onApply={applyKept}
/>;
```

Update each hunk's `decision` to `"kept"` or `"discarded"` yourself. Apply stays disabled while any hunk is pending.

### `elements-file-tree`

```tsx
import { FileTree } from "@/components/assistant-ui/elements/file-tree";

<FileTree
  nodes={[
    { path: "src", name: "src", depth: 0, kind: "folder" },
    {
      path: "src/parser.ts",
      name: "parser.ts",
      depth: 1,
      kind: "file",
      additions: 12,
    },
  ]}
  visibleCount={2}
  totalAdditions={12}
  totalDeletions={0}
/>;
```

`nodes` is a flat list in display order. `depth` sets the indent.

### `elements-code-runner`

```tsx
import { CodeRunner } from "@/components/assistant-ui/elements/code-runner";

<CodeRunner
  language="python"
  code="print(2 + 2)"
  state="ok"
  output={["4"]}
  onRun={run}
/>;
```

It displays a run and executes nothing. `state` is `"idle"`, `"running"`, `"ok"` or `"error"`.

### `elements-shiki-highlighter`

```tsx
import { SyntaxHighlighter } from "@/components/assistant-ui/elements/shiki-highlighter";

<SyntaxHighlighter
  language="ts"
  code="export const answer = 42;"
  highlightLines={[1]}
/>;
```

Pass `streaming` while the code is still arriving; it renders plain text until the prop is false. For code blocks inside messages use the `shiki-highlighter` item.

## Permissions and servers

### `elements-permission-grant`

```tsx
import { PermissionGrant } from "@/components/assistant-ui/elements/permission-grant";

<PermissionGrant
  capability="Read repository files"
  requester="Code agent"
  reach={["src/**", "docs/**"]}
  scope={scope}
  onGrant={setScope}
/>;
```

`scope` starts as `"pending"` and becomes `"session"`, `"always"` or `"denied"`. To approve a single action use `elements-approval-card`.

### `elements-elicitation-form`

```tsx
import { ElicitationForm } from "@/components/assistant-ui/elements/elicitation-form";

<ElicitationForm
  server="github"
  message="Which repository should the issue go to?"
  fields={[
    {
      name: "repo",
      label: "Repository",
      value: repo,
      kind: "text",
      required: true,
    },
  ]}
  state={state}
  onFieldChange={changeField}
  onAccept={accept}
  onDecline={decline}
/>;
```

Without `onFieldChange` the fields are read-only. Every value is a string, and a `"toggle"` field uses `"true"` and `"false"`. `state` is `"request"`, `"accepted"` or `"declined"`.

### `elements-mcp-server-panel`

```tsx
import { McpServerPanel } from "@/components/assistant-ui/elements/mcp-server-panel";

<McpServerPanel
  servers={[
    {
      id: "linear",
      name: "Linear",
      transport: "http",
      status: "needs-auth",
      tools: ["create_issue"],
    },
  ]}
  expandedId={expandedId}
  onToggle={toggleServer}
  onAuthorize={authorize}
/>;
```

A status display. The working connector dialog is the `mcp-config` item with `@assistant-ui/react-mcp`; see [react-mcp](../../react-mcp/SKILL.md).
