# Tool UI and model context in Solid

How a toolkit is written, how its tools reach the route, and what a tool call contains is in [what Vue, Solid and Svelte share](../../runtime/references/vue-solid-svelte.md#toolkits). This file covers the Solid side.

## Contents

- [Register components](#register-components)
- [Tool UI components](#tool-ui-components)
- [Tools that wait for the user](#tools-that-wait-for-the-user)
- [Approvals](#approvals)
- [Data parts](#data-parts)
- [Model context](#model-context)

## Register components

```tsx title="src/toolkit.tsx"
import {
  defineToolkit,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/core/react";
import type { Component } from "solid-js";
import type { ToolUIProps } from "@assistant-ui/solid";
import { z } from "zod";
import { DeployApproval } from "./DeployApproval";
import { PickDate } from "./PickDate";
import { WeatherCard } from "./WeatherCard";

const solidUI = (component: Component<{ tool: ToolUIProps }>) =>
  component as unknown as ToolCallMessagePartComponent;

export const toolkit = defineToolkit({
  weather: { type: "backend", render: solidUI(WeatherCard) },
  deploy: { type: "backend", render: solidUI(DeployApproval) },
  pick_date: {
    type: "human",
    description: "Ask the user to pick a date.",
    parameters: z.object({ question: z.string() }),
    render: solidUI(PickDate),
  },
});
```

Pass it as `tools: Tools({ toolkit })` in the provider's config. A renderer that belongs to one page can be registered from a component instead: `onSettled(() => aui.tools.setToolUI("weather", solidUI(WeatherCard)))`.

A tool without a registered component falls to the `"tool-call"` entry of [`MessagePrimitiveParts`](./ui.md#message-parts).

## Tool UI components

React spreads the part into props. Solid passes one object as `tool`. Read it through `props.tool`, because it changes while the call streams:

```tsx title="src/WeatherCard.tsx"
import type { ToolUIProps } from "@assistant-ui/solid";
import { Show } from "solid-js";

export const WeatherCard = (props: { tool: ToolUIProps }) => {
  const city = () => (props.tool.part.args as { city?: string }).city;
  const result = () =>
    props.tool.part.result as { temperature: number } | undefined;

  return (
    <div>
      <span>{city() ?? "..."}</span>{" "}
      <Show when={result()} fallback="Checking">
        {(weather) => <span>{weather().temperature}°C</span>}
      </Show>
    </div>
  );
};
```

| Field | Use |
| --- | --- |
| `tool.part` | The call, with its arguments, status and result |
| `tool.addResult(result)` | Finish a call that waits for the user |
| `tool.resume(payload)` | Continue a call that a browser tool paused with `human()`. Any other call needs `onResumeToolCall` on the runtime, or this throws |
| `tool.respondToApproval(response)` | Answer a server approval; returns a promise that rejects when the answer was not recorded |

## Tools that wait for the user

```tsx title="src/PickDate.tsx"
import type { ToolUIProps } from "@assistant-ui/solid";
import { createSignal, Show } from "solid-js";

export const PickDate = (props: { tool: ToolUIProps }) => {
  const [date, setDate] = createSignal("");
  const question = () =>
    (props.tool.part.args as { question?: string }).question;
  const waiting = () => props.tool.part.status.type === "requires-action";
  const picked = () => (props.tool.part.result as { date?: string })?.date;

  return (
    <Show when={waiting()} fallback={<p>Picked {picked()}</p>}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.tool.addResult({ date: date() });
        }}
      >
        <label>
          {question()}{" "}
          <input
            type="date"
            required
            value={date()}
            onInput={(event) => setDate(event.currentTarget.value)}
          />
        </label>
        <button type="submit">Confirm</button>
      </form>
    </Show>
  );
};
```

Call `addResult` once. The model sees the answer only if `sendAutomaticallyWhen` sends the next request.

## Approvals

Solid has no ready-made controls for a tool gated on the server, so an approval without a component leaves the chat waiting. Show the buttons while the request is open, and handle the rejected promise:

```tsx title="src/DeployApproval.tsx"
import { useAuiState, type ToolUIProps } from "@assistant-ui/solid";
import { createSignal, Show } from "solid-js";

export const DeployApproval = (props: { tool: ToolUIProps }) => {
  const canAnswer = useAuiState((s) => s.thread.capabilities.answerToolCall);
  const [error, setError] = createSignal("");
  const isOpen = () => {
    const { approval } = props.tool.part;
    return (
      approval !== undefined &&
      approval.approved === undefined &&
      approval.resolution === undefined
    );
  };

  const respond = async (approved: boolean) => {
    setError("");
    try {
      await props.tool.respondToApproval({ approved });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div>
      <p>{props.tool.part.approval?.prompt ?? props.tool.part.toolName}</p>
      <Show when={isOpen()}>
        <button
          type="button"
          disabled={!canAnswer()}
          onClick={() => respond(true)}
        >
          Allow
        </button>
        <button
          type="button"
          disabled={!canAnswer()}
          onClick={() => respond(false)}
        >
          Deny
        </button>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </div>
  );
};
```

The server half, including signed approval requests, is in [human in the loop](../../tools/references/human-in-loop.md).

## Data parts

A data renderer gets one prop named `data`, with the payload at `data.part.data`:

```tsx title="src/RegisterChart.tsx"
import type { DataMessagePartComponent } from "@assistant-ui/core/react";
import { useAui, type DataUIProps } from "@assistant-ui/solid";
import { onSettled } from "solid-js";

const Chart = (props: { data: DataUIProps<{ points: number[] }> }) => (
  <pre>{props.data.part.data.points.join(", ")}</pre>
);

export const RegisterChart = () => {
  const aui = useAui();
  onSettled(() =>
    aui.dataRenderers.setDataUI(
      "chart",
      Chart as unknown as DataMessagePartComponent,
    ),
  );

  return null;
};
```

`setFallbackDataUI(component)` handles every other name.

## Model context

This does what `useAssistantInstructions` does in React:

```ts title="src/useInstructions.ts"
import { useAui } from "@assistant-ui/solid";
import { createEffect, type Accessor } from "solid-js";

export const useInstructions = (text: Accessor<string>) => {
  const aui = useAui();
  createEffect(text, (system) =>
    aui.modelContext.register({ getModelContext: () => ({ system }) }),
  );
};
```

Call it in a component below `AuiProvider`, not in the one that renders the provider, which sits outside it. The route has to pass `system` on as `instructions`.
