# Nuxt pages, storage and server rendering

Which runtime to pick, its options, and external stores are in [what Vue, Solid and Svelte share](../../runtime/references/vue-solid-svelte.md). This file has the Nuxt side.

## Contents

- [Save chats in your own database](#save-chats-in-your-own-database)
- [Assistant Cloud](#assistant-cloud)
- [Server rendering](#server-rendering)

## Save chats in your own database

Load the messages in the page and pass them in. The chat reads `id` and `messages` once, so key the component by the chat id:

```vue title="app/components/SavedChat.client.vue"
<script setup lang="ts">
import { AISDKChat } from "@assistant-ui/ai-sdk";
import { AuiConfig, AuiProvider } from "@assistant-ui/vue";
import type { UIMessage } from "ai";
import Thread from "~/components/assistant-ui/thread.vue";

const props = defineProps<{ id: string; messages: UIMessage[] }>();

const config = AuiConfig({
  threads: AISDKChat({ id: props.id, messages: props.messages }),
});
</script>

<template>
  <AuiProvider :config="config">
    <div class="h-dvh"><Thread /></div>
  </AuiProvider>
</template>
```

```vue title="app/pages/chat/[id].vue"
<script setup lang="ts">
const id = useRoute().params.id as string;
const { data } = await useFetch(`/api/chats/${id}`);
</script>

<template>
  <SavedChat v-if="data" :id="id" :key="id" :messages="data.messages" />
</template>
```

The route saves the finished conversation as shown in [what Vue, Solid and Svelte share](../../runtime/references/vue-solid-svelte.md#save-chats-in-your-own-database).

## Assistant Cloud

```vue title="app/components/Assistant.client.vue"
<script setup lang="ts">
import { AISDKThreads } from "@assistant-ui/ai-sdk";
import { AuiConfig, AuiProvider } from "@assistant-ui/vue";
import { AssistantCloud } from "assistant-cloud";
import Thread from "~/components/assistant-ui/thread.vue";
import ThreadList from "~/components/assistant-ui/thread-list.vue";

const cloud = new AssistantCloud({
  baseUrl: useRuntimeConfig().public.assistantBaseUrl as string,
  authToken: async () => {
    const response = await fetch("/api/assistant-ui-token", { method: "POST" });
    return response.ok ? response.text() : null;
  },
});

const config = AuiConfig({ threads: AISDKThreads({ cloud }) });
</script>

<template>
  <AuiProvider :config="config">
    <div class="flex h-dvh">
      <aside class="w-64 shrink-0 border-r p-2"><ThreadList /></aside>
      <Thread class="min-w-0 flex-1" />
    </div>
  </AuiProvider>
</template>
```

What it stores and who may sign in is in [the shared reference](../../runtime/references/vue-solid-svelte.md#assistant-cloud). Create the `AssistantCloud` instance once, not inside a computed config.

To keep the open thread in the URL, hold its id in a ref, pass `threadId: id.value` in a computed config, and set the ref synchronously in `onThreadIdChange` together with the query parameter. The [cloud page](https://www.assistant-ui.com/docs/vue/cloud) has the full component.

## Server rendering

- Keep `AuiProvider`, `AuiConfig` and the runtime in a `.client.vue` component. Do not create them in `app.vue`, in a page's `setup`, or in a plugin that also runs on the server.
- Fetch data for the chat in the page, which renders on the server, and pass it down as props.
- Outside Nuxt, render the component after mount: a `v-if` on a ref that `onMounted` sets, or `defineAsyncComponent` with a browser check.
- Provider keys and `streamText` stay in `server/`. Anything in `runtimeConfig.public` reaches the browser.
