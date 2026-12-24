# Tool calls and model context in Svelte

How a toolkit is written, how its tools reach the route, and what a tool call contains is in [what Vue, Solid and Svelte share](../../runtime/references/vue-solid-svelte.md#toolkits). In Svelte a toolkit defines tools but draws nothing: you draw every call from the message parts.

## Contents

- [Define browser tools](#define-browser-tools)
- [Draw a tool call](#draw-a-tool-call)
- [Data parts](#data-parts)
- [Model context](#model-context)

## Define browser tools

Tools that only run on the server need nothing here. For a tool that runs in the browser or waits for the user, the types still ask for a renderer, so pass an empty one:

```ts title="src/lib/toolkit.ts"
import { defineToolkit } from "@assistant-ui/core/react";
import { z } from "zod";

export const toolkit = defineToolkit({
  get_time_zone: {
    type: "frontend",
    description: "Get the user's time zone.",
    parameters: z.object({}),
    execute: async () => ({
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
    render: () => null,
  },
  pick_date: {
    type: "human",
    description: "Ask the user to pick a date.",
    parameters: z.object({ question: z.string() }),
    render: () => null,
  },
});
```

Pass it as `tools: Tools({ toolkit })` in the config of `provideAui`.

## Draw a tool call

Give the component the part's handle, as [`Parts.svelte`](./ui.md#message-parts-and-markdown) does. Inside, `s.part` is the call. Branch on `toolName` for a tool of its own look, and keep a default for the rest:

```svelte title="src/lib/ToolCall.svelte"
<script lang="ts">
  import { useAuiState, type PartItem } from "@assistant-ui/svelte";

  let { item }: { item: PartItem } = $props();

  // The handle belongs to this position in the list and never changes.
  // svelte-ignore state_referenced_locally
  const { aui } = item;
  // svelte-ignore state_referenced_locally
  const part = useAuiState(
    (s) => (s.part.type === "tool-call" ? s.part : undefined),
    { item },
  );
  const call = $derived(part.current);
  const needsApproval = $derived(
    call?.approval !== undefined &&
      call.approval.approved === undefined &&
      call.approval.resolution === undefined,
  );
  let date = $state("");
  let error = $state("");

  const respond = async (approved: boolean) => {
    error = "";
    try {
      await aui.part.respondToToolApproval({ approved });
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  };
</script>

{#if call}
  {#if needsApproval}
    <p>{call.approval?.prompt ?? `Allow ${call.toolName}?`}</p>
    <button type="button" onclick={() => respond(true)}>Allow</button>
    <button type="button" onclick={() => respond(false)}>Deny</button>
  {:else if call.toolName === "pick_date" && call.status.type === "requires-action"}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        aui.part.addToolResult({ date });
      }}
    >
      <label>
        {(call.args as { question?: string }).question}
        <input type="date" bind:value={date} required />
      </label>
      <button type="submit">Confirm</button>
    </form>
  {:else if call.result !== undefined}
    <strong>{call.toolName}</strong>
    <pre>{JSON.stringify(call.result, null, 2)}</pre>
  {:else}
    <p>{call.toolName}: {call.status.type}</p>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
{/if}
```

| Method of `item.aui.part` | Use it for |
| --- | --- |
| `respondToToolApproval(response)` | A server approval request. Returns a promise that rejects when the answer was not recorded |
| `addToolResult(result)` | A call without a result, such as a form the user fills in. Call it once |
| `resumeToolCall(payload)` | A call that a browser tool paused with `human()`. Any other call needs `onResumeToolCall` on the runtime, or this throws |

The model sees an answer only if `sendAutomaticallyWhen` sends the next request. There are no ready-made approval controls, so a gated tool without buttons leaves the chat waiting. The server half is in [human in the loop](../../tools/references/human-in-loop.md).

## Data parts

A part that the server streams as `data-chart` arrives with `part.type === "data"`, `part.name === "chart"` and the payload in `part.data`. Add a branch for it next to the others in `Parts.svelte`.

## Model context

This does what `useAssistantInstructions` does in React:

```ts title="src/lib/instructions.svelte.ts"
import { useAui } from "@assistant-ui/svelte";

export const useInstructions = (text: () => string) => {
  const aui = useAui();
  $effect(() => {
    const system = text();
    return aui.modelContext.register({ getModelContext: () => ({ system }) });
  });
};
```

Call it during initialization of a component below the one that calls `provideAui`, for example `useInstructions(() => prompt)`. The route has to pass `system` on as `instructions`.
