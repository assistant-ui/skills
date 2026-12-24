# Model context

Model context is the merged set of system text, tools, and call settings that mounted components contribute. The hooks and toolkits register here for you. Use it directly to register tools and text together, to order or cap the text, or to build context outside React.

## Contents

- [Register a provider](#register-a-provider)
- [How providers merge](#how-providers-merge)
- [Order and size](#order-and-size)
- [Model name and call settings](#model-name-and-call-settings)
- [ModelContextRegistry](#modelcontextregistry)

## Register a provider

```tsx title="components/catalog-copilot.tsx"
"use client";

import { useEffect } from "react";
import { tool, useAui } from "@assistant-ui/react";
import { z } from "zod";

const searchCatalog = tool({
  description: "Searches the product catalog.",
  parameters: z.object({ query: z.string() }),
  execute: async ({ query }) => {
    const response = await fetch(`/api/catalog?q=${encodeURIComponent(query)}`);
    return response.json();
  },
});

export function CatalogCopilot({ category }: { category: string }) {
  const aui = useAui();

  useEffect(
    () =>
      aui.modelContext.register({
        getModelContext: () => ({
          system: `The user is browsing ${category}. Use search_catalog for products.`,
          tools: { search_catalog: searchCatalog },
        }),
      }),
    [aui, category],
  );

  return null;
}
```

`register` returns the unsubscribe function, so return it from the effect. Define tools outside the component: a new tool object under the same name counts as a different tool.

A tool registered this way runs in the browser and uploads its schema, so the route needs `frontendTools`. It has no renderer, and its calls show as `ToolFallback`. When the tool needs its own UI or runs on the server, use a toolkit instead: [tools](../../tools/SKILL.md).

A provider may also have `subscribe(callback)`. Call the callback when the tools change without re-registering, so that `useAuiState((s) => s.modelContext.toolNames)` stays current.

## How providers merge

- System texts are joined with a blank line, highest `priority` first, then in registration order.
- Tools merge by name. Two different tools with one name and the same priority throw "You tried to define a tool with the name X, but it already exists." With different priorities, the higher one wins field by field.
- `callSettings` and `config` merge field by field, and the higher priority wins.
- A tool from an iframe never replaces one of yours: [assistant-frame.md](./assistant-frame.md).

## Order and size

`priority` defaults to 0 and applies to the whole provider:

```ts
aui.modelContext.register({
  getModelContext: () => ({ system: longReferenceText, priority: -1 }),
});
```

Cap the merged text when the transport or model has a hard limit:

```tsx
import { AuiConfig, ModelContextClient, Tools } from "@assistant-ui/react";
import toolkit from "./toolkit";

const config = AuiConfig({
  modelContext: ModelContextClient({ maxSystemLength: 40_000 }),
  tools: Tools({ toolkit }),
});
```

The limit is in characters. Parts are kept whole from the highest priority down, the first that does not fit is cut, and the rest are dropped. To combine parts your own way, pass `mergeSystem: (parts) => string` instead, which receives `{ system, priority }` objects. Passing both options throws.

## Model name and call settings

A provider can also send a model choice or sampling settings, which arrive in the request body as `config` and `callSettings`:

```tsx title="components/model-choice.tsx"
"use client";

import { useEffect } from "react";
import { useAui } from "@assistant-ui/react";

export function ModelChoice({ modelName }: { modelName: string }) {
  const aui = useAui();
  useEffect(
    () =>
      aui.modelContext.register({
        getModelContext: () => ({ config: { modelName } }),
      }),
    [aui, modelName],
  );
  return null;
}
```

The route reads `config.modelName` and must check it against its own list before using it. Never put an API key in `config`.

## ModelContextRegistry

A registry collects tools and instructions without React. Its main use is inside an iframe, published with `AssistantFrameProvider`. It is itself a provider, so `aui.modelContext.register(registry)` works too.

```ts title="lib/registry.ts"
import { ModelContextRegistry } from "@assistant-ui/react";
import { z } from "zod";

export const registry = new ModelContextRegistry();

const convertCurrency = {
  toolName: "convert_currency",
  description: "Converts an amount between currencies.",
  parameters: z.object({
    amount: z.number(),
    from: z.string(),
    to: z.string(),
  }),
  execute: async (args: { amount: number; from: string; to: string }) => {
    const response = await fetch("/api/convert", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return response.json();
  },
};

const tool = registry.addTool(convertCurrency);
const note = registry.addInstruction("Show amounts with two decimals.");

export function goOffline() {
  tool.update({ ...convertCurrency, disabled: true });
  note.update("Currency conversion is offline.");
}
```

Handles from `addTool` and `addInstruction` have `update` and `remove`. `addProvider` nests another provider and returns only `remove`. Changes notify the runtime or the parent window at once.
