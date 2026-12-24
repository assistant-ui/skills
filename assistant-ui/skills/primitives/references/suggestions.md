# Suggestions

Suggestions are prompts that the user can send with one click. There are two sources, and they differ in who provides them.

| Source | Where it is set | Use it for |
| --- | --- | --- |
| Static | `Suggestions([...])` in the provider's `config` | Starters on the welcome screen |
| Runtime | `s.thread.suggestions`, from a `suggestion` adapter or a `suggestions` option | Follow-ups that depend on the conversation |

## Welcome prompts

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Suggestions,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { CustomThread } from "@/components/custom-thread";

export function Assistant() {
  const runtime = useChatRuntime();
  const config = AuiConfig({
    suggestions: Suggestions([
      "What can you do?",
      {
        title: "Plan a trip",
        label: "for three days in Lisbon",
        prompt: "Plan a three day trip to Lisbon.",
      },
    ]),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <CustomThread />
    </AssistantRuntimeProvider>
  );
}
```

```tsx title="components/welcome.tsx"
"use client";

import {
  AuiIf,
  SuggestionPrimitive,
  ThreadPrimitive,
} from "@assistant-ui/react";

export function Welcome() {
  return (
    <AuiIf condition={(s) => s.thread.isEmpty}>
      <div className="grid gap-2 sm:grid-cols-2">
        <ThreadPrimitive.Suggestions>
          {() => (
            <SuggestionPrimitive.Trigger
              send
              className="rounded-xl border p-3 text-start"
            >
              <SuggestionPrimitive.Title className="block font-medium" />
              <SuggestionPrimitive.Description className="text-muted-foreground block" />
            </SuggestionPrimitive.Trigger>
          )}
        </ThreadPrimitive.Suggestions>
      </div>
    </AuiIf>
  );
}
```

`Description` shows the suggestion's `label`. A plain string is both title and prompt. To change the list with app state, pass a different array; a config built in render is fine.

## Send or fill in

| Props | A click |
| --- | --- |
| `send` | Sends the prompt at once and clears the composer |
| `send clearComposer={false}` | Sends the prompt and keeps the user's draft |
| none | Replaces the draft with the prompt, for editing first |
| `clearComposer={false}` | Appends the prompt to the draft |

During a run, a sending suggestion joins the message queue and leaves the draft alone when the runtime has a queue, and is disabled when it does not. `isSendDisabled` also disables it.

A suggestion object can carry `custom`. When it sends, that becomes the message's `metadata.custom`, so the backend can tell which one was picked. Filling the composer drops it.

## Follow-ups after an answer

`createSuggestionAdapter` builds a prompt from the recent messages and asks your model for new suggestions after each turn. It works with `useChatRuntime` and `useLocalRuntime`:

```tsx title="app/follow-up-assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  createSuggestionAdapter,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { CustomThread } from "@/components/custom-thread";

const suggestion = createSuggestionAdapter({
  count: 3,
  async complete({ prompt, signal }) {
    const response = await fetch("/api/suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal,
    });
    return (await response.json()) as string[];
  },
});

export function FollowUpAssistant() {
  const runtime = useChatRuntime({ adapters: { suggestion } });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <CustomThread />
    </AssistantRuntimeProvider>
  );
}
```

```ts title="app/api/suggestions/route.ts"
import { openai } from "@ai-sdk/openai";
import { generateText, Output } from "ai";
import { z } from "zod";

export async function POST(req: Request) {
  const { prompt }: { prompt: string } = await req.json();

  const { output } = await generateText({
    model: openai("gpt-6-luna"),
    prompt,
    output: Output.object({
      schema: z.object({ suggestions: z.array(z.string()).max(5) }),
    }),
    abortSignal: req.signal,
  });

  return Response.json(output.suggestions);
}
```

If your app already knows what to offer, skip the adapter and pass `suggestions: [{ prompt, title?, label? }]` to `useChatRuntime` or `useExternalStoreRuntime`. With an adapter on `useChatRuntime`, that option is ignored.

Render follow-ups from the thread state:

```tsx title="components/follow-ups.tsx"
"use client";

import { AuiIf, ThreadPrimitive, useAuiState } from "@assistant-ui/react";

export function FollowUps() {
  const suggestions = useAuiState((s) => s.thread.suggestions);

  return (
    <AuiIf condition={(s) => !s.thread.isEmpty && !s.thread.isRunning}>
      <div className="flex flex-wrap gap-2">
        {suggestions.map(({ prompt, title, custom }) => (
          <ThreadPrimitive.Suggestion
            key={prompt}
            prompt={prompt}
            custom={custom}
            send
            className="rounded-full border px-3 py-1 text-sm"
          >
            {title ?? prompt}
          </ThreadPrimitive.Suggestion>
        ))}
      </div>
    </AuiIf>
  );
}
```

`npx shadcn@latest add @assistant-ui/follow-up-suggestions` installs a styled version, `ThreadFollowupSuggestions`.

## Gotchas

**Follow-ups never appear in `ThreadPrimitive.Suggestions`.** That iterator shows the static list when there is one, and the runtime's suggestions only without it. When an app has both, render follow-ups from `s.thread.suggestions` as above.

**A single hard-coded prompt** needs no config: `<ThreadPrimitive.Suggestion prompt="Write a haiku" send>Write a haiku</ThreadPrimitive.Suggestion>`.
