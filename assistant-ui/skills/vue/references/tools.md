# Tools, tool UI and model context in Vue

How a toolkit is written, how its tools reach the route, and what a tool call contains is in [what Vue, Solid and Svelte share](../../runtime/references/vue-solid-svelte.md#toolkits). This file covers the Vue side.

## Contents

- [Register components](#register-components)
- [Tool UI components](#tool-ui-components)
- [Tools that wait for the user](#tools-that-wait-for-the-user)
- [Approvals](#approvals)
- [Data parts](#data-parts)
- [Generative UI](#generative-ui)
- [Model context](#model-context)

## Register components

```ts title="app/lib/toolkit.ts"
import {
  defineToolkit,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/core/react";
import type { Component } from "vue";
import { z } from "zod";
import PickDate from "~/components/PickDate.vue";
import WeatherCard from "~/components/WeatherCard.vue";

const vueUI = (component: Component) =>
  component as unknown as ToolCallMessagePartComponent;

export const toolkit = defineToolkit({
  weather: { type: "backend", render: vueUI(WeatherCard) },
  pick_date: {
    type: "human",
    description: "Ask the user to pick a date.",
    parameters: z.object({ question: z.string() }),
    render: vueUI(PickDate),
  },
});
```

Register it once, next to the runtime, and import it from a module so its identity stays stable:

```vue title="app/components/Assistant.client.vue"
<script setup lang="ts">
import { AISDKChat } from "@assistant-ui/ai-sdk";
import { Tools } from "@assistant-ui/core/react";
import { AuiConfig, AuiProvider } from "@assistant-ui/vue";
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import Thread from "~/components/assistant-ui/thread.vue";
import { toolkit } from "~/lib/toolkit";

const config = AuiConfig({
  threads: AISDKChat({
    sendAutomaticallyWhen: (chat) =>
      lastAssistantMessageIsCompleteWithToolCalls(chat) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(chat),
  }),
  tools: Tools({ toolkit }),
});
</script>

<template>
  <AuiProvider :config="config">
    <div class="h-dvh"><Thread /></div>
  </AuiProvider>
</template>
```

A renderer that belongs to one page can be registered from a component instead: call `aui.tools.setToolUI("weather", component)` in `onMounted` and the returned function in `onUnmounted`.

## Tool UI components

React spreads the part into props. Vue passes one object, so declare exactly one prop named `tool`:

```vue title="app/components/WeatherCard.vue"
<script setup lang="ts">
import type { ToolUIProps } from "@assistant-ui/vue";
import { computed } from "vue";

const props = defineProps<{ tool: ToolUIProps }>();

const city = computed(() => (props.tool.part.args as { city?: string }).city);
const result = computed(
  () => props.tool.part.result as { temperature: number } | undefined,
);
</script>

<template>
  <div class="my-2 rounded-xl border px-4 py-3 text-sm">
    <span>{{ city ?? "..." }}</span>
    <span v-if="result">{{ result.temperature }}°C</span>
    <span v-else-if="tool.part.status.type === 'running'">Checking</span>
    <span v-else>No result</span>
  </div>
</template>
```

| Field | Use |
| --- | --- |
| `tool.part` | The call, with its arguments, status and result |
| `tool.addResult(result)` | Finish a call that waits for the user |
| `tool.resume(payload)` | Continue a call that a browser tool paused with `human()`. Any other call needs `onResumeToolCall` on the runtime, or this throws |
| `tool.respondToApproval(response)` | Answer a server approval; returns a promise that rejects when the answer was not recorded |

`args` streams in, so every field can be missing while `status.type` is `"running"`. A component with a missing or differently named prop still renders, but its data lands in `$attrs`. Without a registered UI the call falls to the `#tool-call` slot, which is `tool-fallback.vue` in the registry `message.vue`.

## Tools that wait for the user

```vue title="app/components/PickDate.vue"
<script setup lang="ts">
import type { ToolUIProps } from "@assistant-ui/vue";
import { computed, ref } from "vue";

const props = defineProps<{ tool: ToolUIProps }>();

const date = ref("");
const question = computed(
  () => (props.tool.part.args as { question?: string }).question,
);
const waiting = computed(
  () => props.tool.part.status.type === "requires-action",
);
</script>

<template>
  <form
    v-if="waiting"
    class="my-2 flex gap-2"
    @submit.prevent="tool.addResult({ date })"
  >
    <label>{{ question }} <input v-model="date" type="date" required /></label>
    <button type="submit">Confirm</button>
  </form>
  <p v-else>Picked {{ (tool.part.result as { date?: string })?.date }}</p>
</template>
```

Call `addResult` once. The model sees the answer only if `sendAutomaticallyWhen` sends the next request.

## Approvals

`tool-fallback.vue` already shows the controls for a tool gated on the server, so you need a component only for a custom look. Show the buttons while the request is open, and handle the rejected promise:

```vue title="app/components/DeployApproval.vue"
<script setup lang="ts">
import { useAuiState, type ToolUIProps } from "@assistant-ui/vue";
import { computed, ref } from "vue";

const props = defineProps<{ tool: ToolUIProps }>();

const canAnswer = useAuiState((s) => s.thread.capabilities.answerToolCall);
const error = ref("");
const approval = computed(() => props.tool.part.approval);
const isOpen = computed(
  () =>
    approval.value !== undefined &&
    approval.value.approved === undefined &&
    approval.value.resolution === undefined,
);

const respond = async (approved: boolean) => {
  error.value = "";
  try {
    await props.tool.respondToApproval({ approved });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
};
</script>

<template>
  <div v-if="isOpen">
    <p>Allow {{ tool.part.toolName }}?</p>
    <button type="button" :disabled="!canAnswer" @click="respond(true)">
      Allow
    </button>
    <button type="button" :disabled="!canAnswer" @click="respond(false)">
      Deny
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
  <p v-else-if="approval?.approved === false">Denied</p>
</template>
```

When `approval.options` is set, offer only those and answer with `{ optionId }`. The server half, including signed approval requests, is in [human in the loop](../../tools/references/human-in-loop.md).

## Data parts

A data renderer gets one prop named `data`, of type `DataUIProps<T>`, with the payload at `data.part.data`:

```vue title="app/components/RegisterChart.vue"
<script setup lang="ts">
import type { DataMessagePartComponent } from "@assistant-ui/core/react";
import { useAui } from "@assistant-ui/vue";
import { onMounted, onUnmounted } from "vue";
import ChartData from "./ChartData.vue";

const aui = useAui();
let unregister: (() => void) | undefined;
onMounted(() => {
  unregister = aui.dataRenderers.setDataUI(
    "chart",
    ChartData as unknown as DataMessagePartComponent,
  );
});
onUnmounted(() => unregister?.());
</script>

<template><slot /></template>
```

`setFallbackDataUI(component)` handles every other name.

## Generative UI

In spec mode the model answers with a spec of cards, tables, charts and form controls, and Vue components draw it. Frame mode with `createWidgetToolkit` is React only. Install `@assistant-ui/generative-ui`, `generative-frame` and `zod`, then:

```ts title="app/lib/spec.ts"
import { Tools } from "@assistant-ui/core/react";
import { toSpecCatalog } from "@assistant-ui/generative-ui/vue";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui/vue";
import { toolkit } from "~/lib/toolkit";

const { catalog, components } = toSpecCatalog();
const spec = createSpecToolkit(catalog, { components });

export const tools = Tools({
  toolkit: {
    ...toolkit,
    ...spec.entries({ execution: "frontend", display: "standalone" }),
  },
});

export const guidance = (spec.modules ?? [])
  .map((module) => module.guidance())
  .join("\n\n");
```

Use `tools` in `AuiConfig`, and register `guidance` as a system instruction as shown below; without it the model does not know the spec format. The vocabulary ships no styles: `npx shadcn-vue@latest add https://r.assistant-ui.com/generative-ui-style.json` adds its stylesheet to your CSS. Custom components and actions are in [generative-ui](../../generative-ui/SKILL.md).

## Model context

This does what `useAssistantInstructions` does in React:

```ts title="app/composables/useInstructions.ts"
import { useAui } from "@assistant-ui/vue";
import { onScopeDispose, toValue, watch, type MaybeRefOrGetter } from "vue";

export function useInstructions(text: MaybeRefOrGetter<string>) {
  const aui = useAui();
  const unregister = aui.modelContext.register({
    getModelContext: () => ({ system: toValue(text) }),
    subscribe: (callback) =>
      watch(() => toValue(text), callback, { flush: "sync" }),
  });
  onScopeDispose(unregister);
}
```

Call it in the `setup` of a component below `AuiProvider`, not in the component that renders the provider, which sits outside it. The route has to pass `system` on as `instructions`.
