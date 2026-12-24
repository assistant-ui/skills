# Sub-agents in a tool call

When a main agent calls another agent as a tool, the sub-agent has its own conversation. assistant-ui renders that conversation inside the tool call, read-only, with the same message primitives and the same tool renderers as the main thread.

The conversation comes from one of two places:

| Runtime | Where the sub-agent's messages are | Render with |
| --- | --- | --- |
| AG-UI, LangChain (`react-langchain`), OpenCode | The runtime fills `part.messages` by itself | `MessagePartPrimitive.Messages` |
| `useExternalStoreRuntime` | Your `convertMessage` sets `messages` on the tool-call part | `MessagePartPrimitive.Messages` |
| Backends on `assistant-stream` | `new ToolResponse({ result, messages })` | `MessagePartPrimitive.Messages` |
| AI SDK | Nowhere automatic. What the tool returns stays on `result` | `ReadonlyThreadProvider`, below |
| LangGraph (`react-langgraph`), Google ADK | Not attached. Subgraph messages stream into the parent thread | the main thread |

## Render part.messages

```tsx title="app/sub-agent-toolkit.tsx"
"use client";

import {
  defineToolkit,
  MessagePartPrimitive,
  MessagePrimitive,
} from "@assistant-ui/react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";

export const toolkit = defineToolkit({
  invoke_researcher: {
    type: "backend",
    display: "standalone",
    render: ({ status }) => (
      <section>
        <h4>Researcher{status.type === "running" && " (working)"}</h4>
        <MessagePartPrimitive.Messages>
          {() => (
            <MessagePrimitive.Root>
              <MessagePrimitive.Parts>
                {({ part }) => {
                  if (part.type === "text") return <MarkdownText />;
                  if (part.type === "tool-call") return part.toolUI;
                  return null;
                }}
              </MessagePrimitive.Parts>
            </MessagePrimitive.Root>
          )}
        </MessagePartPrimitive.Messages>
      </section>
    ),
  },
});
```

Mount it with `Tools({ toolkit })` like any toolkit. In a `"use generative"` file write `execute: externalTool()` instead of `type`. The render function receives `{ message }`, so branch on `message.role` when user messages should look different.

A sub-agent that calls `invoke_researcher` itself nests without extra code, because `part.toolUI` is this same renderer. In the installed `Thread` you can skip the renderer altogether: pass `TaskGroup` from the `task-card` element in `components`, and every unregistered call that carries `messages` becomes a card.

## AI SDK

Stream the sub-agent out of the tool as a growing `UIMessage`, and give the main model only its conclusion:

```ts title="app/api/chat/researcher.ts"
import { openai } from "@ai-sdk/openai";
import {
  isStepCount,
  readUIMessageStream,
  streamText,
  tool,
  toUIMessageStream,
} from "ai";
import { z } from "zod";
import { researchTools } from "./research-tools";

export const invokeResearcher = tool({
  description: "Research a question in depth.",
  inputSchema: z.object({ question: z.string() }),
  execute: async function* ({ question }, options) {
    const result = streamText({
      model: openai("gpt-6-luna"),
      instructions: "Research the question, then finish with a short summary.",
      prompt: question,
      tools: researchTools,
      stopWhen: isStepCount(10),
      abortSignal: options.abortSignal,
    });
    for await (const message of readUIMessageStream({
      stream: toUIMessageStream({ stream: result.stream }),
      // Without it a failed researcher looks like a short, finished one.
      terminateOnError: true,
    })) {
      yield message;
    }
  },
  toModelOutput: ({ output }) => ({
    type: "text",
    value:
      output?.parts.findLast((part) => part.type === "text")?.text ??
      "No summary",
  }),
});
```

Add it to the route's tool set as `invoke_researcher: invokeResearcher`, after the toolkit's tools. `toModelOutput` also runs on later turns because the route passes the set to `convertToModelMessages`.

In the browser, convert `result` to a thread message:

```tsx title="app/researcher-tool-ui.tsx"
"use client";

import {
  fromThreadMessageLike,
  MessagePrimitive,
  ReadonlyThreadProvider,
  ThreadPrimitive,
  type ThreadMessageLike,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { useMemo } from "react";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

type Part = Exclude<ThreadMessageLike["content"], string>[number];

const toThreadMessage = (message: UIMessage, id: string, running: boolean) =>
  fromThreadMessageLike(
    {
      role: "assistant",
      content: message.parts.flatMap((part): Part[] => {
        if (part.type === "text") return [{ type: "text", text: part.text }];
        if (isToolUIPart(part))
          return [
            {
              type: "tool-call",
              toolCallId: part.toolCallId,
              toolName: getToolName(part),
              argsText: JSON.stringify(part.input ?? {}),
              result: part.output,
            },
          ];
        return [];
      }),
    },
    id,
    running ? { type: "running" } : { type: "complete", reason: "stop" },
  );

export const ResearcherToolUI: ToolCallMessagePartComponent<
  { question: string },
  UIMessage
> = ({ args, result, status, isError, toolCallId }) => {
  const running = status.type === "running";
  const messages = useMemo(
    () =>
      result && !isError ? [toThreadMessage(result, toolCallId, running)] : [],
    [result, isError, toolCallId, running],
  );

  return (
    <section>
      <h4>{args.question}</h4>
      {isError && <p>The researcher failed</p>}
      <ReadonlyThreadProvider messages={messages}>
        <ThreadPrimitive.Messages>
          {() => (
            <MessagePrimitive.Root>
              <MessagePrimitive.Parts>
                {({ part }) => {
                  if (part.type === "text") return <MarkdownText />;
                  if (part.type === "tool-call")
                    return part.toolUI ?? <ToolFallback {...part} />;
                  return null;
                }}
              </MessagePrimitive.Parts>
            </MessagePrimitive.Root>
          )}
        </ThreadPrimitive.Messages>
      </ReadonlyThreadProvider>
    </section>
  );
};
```

Register it as `invoke_researcher: { execute: externalTool(), display: "standalone", render: ResearcherToolUI }`. The whole sub-agent message is saved with the thread, so keep its tools from returning huge results. `fromThreadMessageLike` is experimental and can change in any release.

`ReadonlyThreadProvider` works outside tool calls too, for any `ThreadMessage[]` you want to show as a transcript.

## Progress across all sub-agents

`s.thread.tasks` lists every tool call that carries `messages`, in document order and with nested ones, so it stays empty for the AI SDK recipe above. Select the array and derive from it with `useMemo`:

```tsx title="components/task-count.tsx"
import { useAuiState } from "@assistant-ui/react";
import { useMemo } from "react";

export function TaskCount() {
  const tasks = useAuiState((s) => s.thread.tasks);
  const running = useMemo(
    () => tasks.filter((task) => task.status.type === "running").length,
    [tasks],
  );
  return tasks.length ? <p>{`${running} of ${tasks.length} running`}</p> : null;
}
```

## Limits

- Nothing inside a nested thread can be answered: `addResult`, `resume` and `respondToApproval` do nothing. `s.thread.capabilities.answerToolCall` is `false` there, so hide the controls. Ask for approval on the outer call instead.
- A nested message left in status `running` keeps the outer message running. If your code fills `messages`, set a final status when the sub-agent ends.
- For timing, spans and waterfalls instead of messages, see the [observability skill](../../observability/SKILL.md).
