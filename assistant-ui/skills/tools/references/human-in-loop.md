# Human in the loop

Three ways a tool UI sends something back to the run. Pick by who owns the work: the user supplies the result (human tool), browser code waits for an answer (`human()`), or the server waits for permission (approval gate).

- [Human tools](#human-tools)
- [Pausing browser code with human()](#pausing-browser-code-with-human)
- [Approval gates](#approval-gates)
- [The approval renderer](#the-approval-renderer)
- [Options and questions](#options-and-questions)
- [LocalRuntime](#localruntime)
- [Gotchas](#gotchas)

All examples use the AI SDK runtime. There the chat continues after an answer only when `sendAutomaticallyWhen` returns true, and the three ways need two different predicates. An app that uses both kinds combines them:

```tsx title="app/use-tool-runtime.ts"
"use client";

import { useChatRuntime } from "@assistant-ui/ai-sdk";
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";

export const useToolRuntime = () =>
  useChatRuntime({
    sendAutomaticallyWhen: (options) =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
  });
```

Use the first predicate alone for human tools and `human()`, and the second alone for approval gates.

## Human tools

The tool has no executor. The renderer collects the input and calls `addResult` once.

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit, humanTool } from "@assistant-ui/react";
import { z } from "zod";
import { DatePickerToolUI } from "./date-picker-tool-ui";

export default defineToolkit({
  select_date: {
    description: "Ask the user to pick a date.",
    parameters: z.object({ prompt: z.string() }),
    execute: humanTool(),
    render: DatePickerToolUI,
  },
});
```

```tsx title="app/date-picker-tool-ui.tsx"
"use client";

import { useState } from "react";
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";

type Answer = { date: string };

export const DatePickerToolUI: ToolCallMessagePartComponent<
  { prompt: string },
  Answer
> = ({ args, result, isError, status, addResult }) => {
  const [value, setValue] = useState("");

  if (isError || status.type === "incomplete") return <p>No date picked</p>;
  if (result) return <p>Picked {result.date}</p>;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        addResult({ date: value });
      }}
    >
      <label>
        {args.prompt}
        <input
          type="date"
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <button type="submit">Confirm</button>
    </form>
  );
};
```

To report that the user declined, pass `new ToolResponse({ result: "The user declined.", isError: true })` from `assistant-stream`. If the user sends a new message instead of answering, the AI SDK runtime closes the call with an error result, which is why the renderer checks `isError`.

## Pausing browser code with human()

A frontend `execute` can stop and ask. `human(payload)` puts the payload on `interrupt.payload`, and whatever the renderer passes to `resume` becomes the return value.

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import { z } from "zod";
import { taskStore } from "./task-store";

export default defineToolkit({
  clear_completed_tasks: {
    description: "Remove every completed task. The UI asks the user first.",
    parameters: z.object({}),
    display: "standalone",
    execute: async (_args, { human }) => {
      "use client";
      const count = taskStore.countCompleted();
      const confirmed = (await human({ count })) === true;
      return { cleared: confirmed ? taskStore.clearCompleted() : 0 };
    },
    render: ({ result, interrupt, resume }) => {
      if (result) return <p>Cleared {result.cleared} tasks</p>;
      if (!interrupt) return <p>Checking tasks</p>;
      const { count } = interrupt.payload as { count: number };
      return (
        <div>
          <p>Remove {count} completed tasks?</p>
          <button type="button" onClick={() => resume(true)}>
            Remove
          </button>
          <button type="button" onClick={() => resume(false)}>
            Keep
          </button>
        </div>
      );
    },
  },
});
```

The pause lives in the page's memory, so it does not survive a reload. Use a human tool when the question must. `human()` throws in a server `execute`, and it is not supported by `LocalRuntime` or the data stream runtime.

## Approval gates

The server holds a call to a backend, MCP or route tool until the user decides. Configure it per call with `toolApproval`, keyed by the model-visible tool name. The toolkit entry itself does not change.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import { AISDKToolkit, type FrontendTools } from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import toolkit from "../../toolkit";

const aiToolkit = new AISDKToolkit({ toolkit });

export async function POST(req: Request) {
  const approvalSecret = process.env.TOOL_APPROVAL_SECRET;
  if (!approvalSecret) {
    return Response.json(
      { error: "TOOL_APPROVAL_SECRET is not set" },
      { status: 500 },
    );
  }

  const { messages, tools }: { messages: UIMessage[]; tools?: FrontendTools } =
    await req.json();

  const aiSDKTools = await aiToolkit.tools({ frontend: tools ?? {} });

  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages, { tools: aiSDKTools }),
    tools: aiSDKTools,
    toolApproval: {
      deploy: (input) =>
        input.target === "production"
          ? { type: "user-approval", reason: "This changes the live site." }
          : "not-applicable",
    },
    experimental_toolApprovalSecret: approvalSecret,
    stopWhen: isStepCount(10),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

What happens: the model calls `deploy`, the stream ends with an approval request, and the renderer shows it. The answer goes into the message, `lastAssistantMessageIsCompleteWithApprovalResponses` posts the thread again, and the route runs the approved call before the model continues. The second request must build the same tool and the same secret.

- A value in `toolApproval` is a status or a function of the tool's input. The statuses are `"user-approval"`, `"approved"`, `"denied"` and `"not-applicable"`, each also as `{ type, reason }`. To decide for many tools at once, pass one function that receives `{ toolCall }`.
- The `reason` of a `user-approval` reaches the renderer as `approval.prompt`. Other request text does not travel on this channel.
- Always set `experimental_toolApprovalSecret`, a random string of 32 or more characters that is the same on every instance. The answer comes back in history that the client posts, so without the signature a client can approve a call the server never asked about. Use `ai` 7.0.178 or later.
- The signature does not stop a replay. Make side effects idempotent, for example by keying them on `toolCallId`.

## The approval renderer

`ToolFallback` already renders every request in this file, so a gated tool without a `render` or `renderText` needs no code. A tool that has one replaces that card, buttons included: handle `approval` in it, or return `<ToolFallback {...props} />` while a request is open. Write a renderer when the user should see more than the arguments:

```tsx title="app/deploy-tool-ui.tsx"
"use client";

import { useState } from "react";
import type {
  ToolApprovalResponse,
  ToolCallMessagePartComponent,
} from "@assistant-ui/react";

export const DeployToolUI: ToolCallMessagePartComponent<
  { target: string },
  { url: string }
> = ({ args, approval, respondToApproval, result, isError }) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answer = async (response: ToolApprovalResponse) => {
    setPending(true);
    setError(null);
    try {
      await respondToApproval(response);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setPending(false);
    }
  };

  if (approval?.resolution) return <p>Request {approval.resolution}</p>;
  if (approval && approval.approved === undefined) {
    return (
      <div>
        <p>Deploy to {args.target}?</p>
        {approval.prompt && <p>{approval.prompt}</p>}
        <button
          type="button"
          disabled={pending}
          onClick={() => void answer({ approved: true })}
        >
          Allow
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void answer({ approved: false, reason: "Not now" })}
        >
          Deny
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  }
  if (approval?.approved === false) return <p>Denied</p>;
  if (isError) return <p>The deploy failed</p>;
  return result ? <a href={result.url}>Deployed</a> : <p>Deploying</p>;
};
```

| Field on `approval` | Meaning |
| --- | --- |
| `approved` | `undefined` while open, then `true` or `false`. `false` comes with `isError` and an error `result` |
| `resolution` | `"cancelled"` or `"expired"`: closed without a decision |
| `isAutomatic` | A server policy decided, not the user. Show a note, not buttons |
| `prompt`, `reason` | The text of the request, and the reason given with the decision |
| `display`, `options`, `allowFreeform`, `dismissible`, `questions` | The shape of a richer request, below |
| `optionId`, `text`, `answers` | What the user chose, for the receipt |

`respondToApproval` is only legal while `approved` and `resolution` are both `undefined`. It throws when no request is open and rejects when the runtime could not record the answer, so use `try` with `await` and enable the controls again.

Set `display: "standalone"` on the toolkit entry so the card is not inside the tool group.

## Options and questions

A host can offer choices ("Allow for this session") or ask a question. `approval.display` says which answer fits:

| `display` | Answer with |
| --- | --- |
| absent or `"decision"` | `{ approved }`, or `{ optionId }` when `options` exist. `text` may only accompany one of them |
| `"select"` | `{ optionId }`, or `{ text }` when `allowFreeform` is set |
| `"text"` | `{ text }` |
| `"questions"` | `{ answers: { [questionId]: { optionIds, text } } }` with every question answered |

- An option's `kind` decides the outcome: `allow-once` and `allow-always` approve, `reject-once` and `reject-always` deny. An option of any other kind needs an explicit value: `{ optionId, approved: true }`. An explicit value also overrides the kind.
- The runtime throws for an unknown option, for text the request does not accept, and for incomplete `answers`. It does not check the rest, so the host has to validate an answer before it acts on it.
- `toolApprovalAcceptsText(approval)` tells you whether to show a text field.
- Offer a way to refuse a question only when `dismissible` is set. The answer is then `{ approved: false }`.
- assistant-ui never stores an "always allow". The host keys its own store on `optionId`.

On the AI SDK runtime these fields are dropped unless you pass `onRespondToToolApproval`, because the built-in answer carries only `approved` and `reason`. With the handler you own the answer, which no longer goes through `sendAutomaticallyWhen`:

```tsx title="app/use-host-approvals.ts"
"use client";

import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";

export const useHostApprovals = () =>
  useChatRuntime({
    // Still sends the answers handed to respondViaAISDK.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onRespondToToolApproval: async (
      response,
      { toolCallId, toolName, respondViaAISDK },
    ) => {
      if (toolName !== "choose_target") return respondViaAISDK();
      const res = await fetch("/api/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolCallId, ...response }),
      });
      if (!res.ok) throw new Error(`Resume failed with ${res.status}`);
    },
  });
```

The runtime does not read the resumed run by itself. Bring it back into the chat once the endpoint has accepted the answer, for example with `resumeStream()` from `useAISDKChat()`, and let the endpoint refuse a second resume.

The route streams the request shape in the `approvalDescriptor` field of a `tool-approval-request` chunk. The [AI SDK page](https://www.assistant-ui.com/docs/runtimes/ai-sdk/v7) has that half. The Eve, OpenCode and Pi runtimes send these shapes and route the answers themselves.

## LocalRuntime

- List your human tools in `unstable_humanToolNames`, and end the run in your adapter with `status: { type: "requires-action", reason: "tool-calls" }`.
- An approval gate is a tool-call part with `approval: { id }` and the same status. When the user decides, the runtime calls your adapter again. After an allow, performing the action is the adapter's job.

The full adapter is on the [LocalRuntime page](https://www.assistant-ui.com/docs/runtimes/custom/local-runtime).

## Gotchas

- **The user answers and nothing happens.** The predicate for the other kind of answer is configured, or none.
- **`Tool call has no pending approval`.** The request was already answered or closed. Render from `approval`, not from local state.
- **An approved call never runs.** The second request did not register the tool, or `TOOL_APPROVAL_SECRET` differs between instances.
- **The card shows Allow and Deny before there is a request.** `approval` is missing while arguments stream. Test `approval && approval.approved === undefined`.
- **Buttons do nothing in a sub-agent transcript.** Readonly threads cannot answer. Read `useAuiState((s) => s.thread.capabilities.answerToolCall)` and hide the controls when it is `false`.
