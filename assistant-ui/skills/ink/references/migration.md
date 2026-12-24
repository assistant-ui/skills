# Bring a web chat to the terminal

The runtime moves over almost unchanged. The interface is written again.

## What moves

| Part of the web app | In the terminal |
| --- | --- |
| API route, agent, database | Unchanged |
| Runtime hook (`useChatRuntime`, `useDataStreamRuntime`, `useLocalRuntime`) | The same hook, with an absolute URL and a token header |
| `ChatModelAdapter`, `RemoteThreadListAdapter` | Unchanged, except for relative URLs and browser storage |
| Tool `parameters` and `execute` | Unchanged, if `execute` uses no browser API |
| Tool `render` | Rewritten with `Box` and `Text` |
| `useAui`, `useAuiState`, `useAuiEvent` | The same, imported from `@assistant-ui/react-ink` |
| `Thread` and other elements | Rewritten with primitives. There is nothing to install. |
| CSS and Tailwind | Ink props: `flexDirection`, `gap`, `padding`, `borderStyle`, `color`, `dimColor` |
| Markdown and code highlighting | `@assistant-ui/react-ink-markdown` |
| `"use client"`, `"use generative"` | Drop them |

## Steps

1. Create the app with `npx assistant-ui@latest create --ink my-cli --force`, or add the packages from [SKILL.md](../SKILL.md) to a new Node package.
2. Move the runtime setup, the adapters, and the tool schemas with their `execute` functions into a package that both apps import. Keep `@assistant-ui/react`, `@assistant-ui/react-ink` and anything that renders out of it.
3. Replace relative URLs. `/api/chat` has to become a full URL from the environment.
4. Replace cookies with a token. The process has no session of the browser, so add a login command and send an `Authorization` header.
5. Write the thread. Start from the one in [SKILL.md](../SKILL.md), then add what your web app shows: sources, reasoning, attachments.
6. Write a terminal `render` for each tool, or leave it to `ToolCallPrimitive.Fallback`.
7. Move browser storage. For threads use `createFileStorageAdapter`, see [adapters](./adapters.md).

Two toolkits with a shared core look like this:

```ts title="packages/shared/src/weather.ts"
import { z } from "zod";

export const weatherTool = {
  description: "Get the current weather for a city.",
  parameters: z.object({ city: z.string() }),
  execute: async ({ city }: { city: string }) => {
    const response = await fetch(
      `https://api.example.com/weather?city=${encodeURIComponent(city)}`,
    );
    return (await response.json()) as { tempC: number };
  },
};
```

```tsx title="apps/cli/src/toolkit.tsx"
import { defineToolkit } from "@assistant-ui/react-ink";
import { weatherTool } from "@acme/shared/weather";
import { Text } from "ink";

export default defineToolkit({
  get_weather: {
    ...weatherTool,
    render: ({ args, result }) => (
      <Text>
        {args.city}: {result ? `${result.tempC} C` : "..."}
      </Text>
    ),
  },
});
```

If the web toolkit is compiled with `"use generative"`, keep the shared object in a plain module as above. The directive needs `execute` written inside the toolkit file, so call the shared function from there.

## What feels different

| On the web | In the terminal |
| --- | --- |
| Click | Tab to the control, then Enter or Space |
| Hover reveals the action bar | Everything is visible, or shown by your own condition |
| Shift Enter for a new line | Works in some terminals only. Ctrl J works in all, see [primitives](./primitives.md#composer). |
| The list scrolls | Messages above `windowSize` are printed into the scrollback and stay as they are |
| Popover for `/` and `@` | Handle commands in `onSubmit`, see [primitives](./primitives.md#slash-commands) |
| Images are shown | A label such as `[image: chart.png]`. Print a URL that the user can open. |
| Dialogs | A `Box` in place of the composer, or a human tool |
