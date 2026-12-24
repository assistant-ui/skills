# generative-frame

`generative-frame` has two halves that never import each other. **Frame mode** renders HTML and SVG that a model wrote, inside a sandboxed iframe. **Spec mode** renders your own components from data the model wrote. The React, Vue, and assistant-ui packages are optional peers.

## Contents

- [Entry points](#entry-points)
- [Frame mode in a thread](#frame-mode-in-a-thread)
- [Frame mode outside a thread](#frame-mode-outside-a-thread)
- [Security model](#security-model)
- [Frame policy](#frame-policy)
- [Spec mode with your own catalog](#spec-mode-with-your-own-catalog)
- [Spec mode without frames, and on React Native](#spec-mode-without-frames-and-on-react-native)
- [Run the tools on the server](#run-the-tools-on-the-server)
- [Gotchas](#gotchas)

## Entry points

| Import | Use it for |
| --- | --- |
| `generative-frame/assistant-ui` | `createWidgetToolkit`, `useWidgetInstructions`: frame mode in a thread |
| `generative-frame/spec/assistant-ui` | `createSpecToolkit`: spec mode in a thread, web and React Native |
| `generative-frame/spec/assistant-ui/vue` | `createSpecToolkit` for `@assistant-ui/vue` |
| `generative-frame/react` | `<Widget>`, `useWidget`, `useThemeTokens` |
| `generative-frame` | `createWidget`, `previewWidget`, `readThemeTokens`, `buildCsp`, `clearWidgetStorage`, without a framework |
| `generative-frame/spec`, `/spec/react`, `/spec/vue` | `defineCatalog`, `createSpecStream`, `validateSpec`, and `SpecRenderer` |
| `generative-frame/tools`, `/spec/tools` | Tool definitions for a server or another agent |
| `generative-frame/prompts`, `/repair` | `buildWidgetGuidance`, `repairLoop` for generating widgets outside the thread |

## Frame mode in a thread

`createWidgetToolkit()` registers four tools. `show_widget` streams HTML or SVG into a frame, `edit_widget` applies exact string replacements to an earlier widget, `preview_widget` renders offscreen, and `read_me` returns the writing guidance. Wire it as in [SKILL.md](../SKILL.md); leave out `spec` for frames only.

```tsx title="app/widgets.tsx"
"use client";

import { createWidgetToolkit } from "generative-frame/assistant-ui";

const allowedTools = new Set(["get_quote"]);

export const widgets = createWidgetToolkit({
  widget: {
    maxHeight: 640,
    csp: { cdnOrigins: ["https://cdn.jsdelivr.net"] },
    onOpenLink: (url) => {
      if (window.confirm(`Open ${url}?`))
        window.open(url, "_blank", "noopener,noreferrer");
    },
    onCallTool: async ({ name, arguments: args }) => {
      if (!allowedTools.has(name)) throw new Error(`Unknown tool ${name}`);
      const response = await fetch(`/api/widget-tools/${name}`, {
        method: "POST",
        body: JSON.stringify(args ?? {}),
      });
      return response.json();
    },
  },
  guidance: {
    cdnOrigins: ["https://cdn.jsdelivr.net"],
    hostApi: { callTool: true },
  },
});
```

The `widget` options configure the frame and `guidance` tells the model about it. **They are separate, so repeat `cdnOrigins`, `connectOrigins`, font origins, and `allowEval` in both**, and set `hostApi.callTool` when you handle `onCallTool`. Otherwise the model writes code the policy blocks.

What the toolkit does for you:

- Markup renders as it streams. Scripts wait until the code is complete, then run once in order.
- `show_widget` and `edit_widget` results wait for the frame and carry `render` with script errors, blocked resources, and a blank flag, so the model can repair its widget. Tune it with `renderReport: { timeoutMs, settleMs }`, or turn it off with `renderReport: false`.
- The widget follows your shadcn theme, live.
- `sendPrompt(text)` in a widget puts text in the composer for the user to send. Pass `widget.onPrompt` to change that.
- State a widget passes to `genframe.setState` is saved on its tool call and restored after a reload when the runtime stores tool interactions.

## Frame mode outside a thread

```tsx title="components/generated-widget.tsx"
"use client";

import { Widget, useThemeTokens } from "generative-frame/react";

export function GeneratedWidget({
  code,
  streaming,
}: {
  code: string;
  streaming: boolean;
}) {
  const tokens = useThemeTokens();
  return (
    <Widget
      code={code}
      streaming={streaming}
      tokens={tokens}
      maxHeight={640}
      onError={(error) => console.warn(error.kind, error.message)}
    />
  );
}
```

Keep `streaming` true until the last chunk, or scripts run against half-written markup. `csp`, `maxHeight`, and other mount options are read once. A handler has to be present at mount to work at all.

## Security model

Treat widget code as untrusted: a model wrote it, possibly after reading untrusted text.

**What the frame isolates.** Each widget loads from a hashed subdomain of `scf.auiusercontent.com`, which is on the Public Suffix List, so the browser treats it as a separate site. Its scripts cannot reach your page's DOM, cookies, or storage. By default every frame also blocks `fetch`, XHR, WebSocket, nested frames, form posts, and `eval`. The code is posted to the frame in the browser and is not uploaded.

**What stays your decision.** Every bridge handler is a capability you hand to model-written code, and it can fire without a click:

| Handler | Without it | When you add it |
| --- | --- | --- |
| `onCallTool` | Calls fail | Allowlist names and validate arguments. Authorize on the server |
| `onOpenLink` | `http(s)` links open in a new tab without asking | Confirm, since a URL can carry data out |
| `onCopyText` | Copying fails | Ask in your own UI first. The request does not prove the user wanted it |
| `onPrompt` | The toolkit fills the composer. Outside it, the call fails | Do not send without letting the user review |
| `onUpdateModelContext` | The toolkit adds up to 4,000 characters to later system prompts, marked as data. Outside it, the call fails | Treat the content as untrusted input |

**What can still leak.** A widget knows what the model wrote into it plus any tool data you send it. It can move that out through link URLs, `sendPrompt`, and the URLs of scripts, styles, fonts, and images on allowed origins. When the conversation holds private data, narrow the CDN list and confirm links.

**Spec mode runs no model code.** The model only picks components, props, and declared actions, so your components and handlers are the whole attack surface. Use `confirm: true` for sensitive actions and `imageOrigins` in `toSpecCatalog` to limit where images load from.

For plain untrusted HTML without the tools and bridge, use `SafeContentFrame` from `safe-content-frame`. It gives the same origin isolation but sets no content policy, so code in it can use the network.

## Frame policy

`csp` accepts these options, or a complete policy string that is used as is:

| Option | Effect | Default |
| --- | --- | --- |
| `cdnOrigins` | Scripts, styles, images, fonts, and media. Replaces the list | `cdnjs.cloudflare.com`, `cdn.jsdelivr.net`, `unpkg.com`, `esm.sh` |
| `connectOrigins` | `fetch`, XHR, and WebSocket | None |
| `imageOrigins` | Extra image origins | None |
| `fontStyleOrigins`, `fontOrigins` | Font stylesheets, font files | None |
| `frameOrigins` | Nested frames | None |
| `allowEval` | `eval` and `new Function` | `false` |

`cdnOrigins: []` blocks all external resources and keeps inline code working. A CDN entry allows any package on that CDN.

Two other hosting modes exist, each with a cost:

- `opaqueOrigin: true` uses a `srcdoc` iframe with `sandbox="allow-scripts"`, for apps that cannot load a third-party domain. Widgets get no storage, and your page's own CSP also applies, so a page policy without `'unsafe-inline'` scripts stops them.
- `unsafeShimDomain` loads the shim from a domain you host. Isolation holds only if that domain is on the Public Suffix List. See the [security page](https://www.assistant-ui.com/generative-frame/docs/security) for what serving it needs.

A frame's storage follows its id. The toolkit derives one from the thread and tool call; outside it, pass `id` from host data. An id taken from model output would let one widget read another's storage.

## Spec mode with your own catalog

`toSpecCatalog` from `@assistant-ui/generative-ui/spec` gives you a ready vocabulary. To expose only your own components, define the catalog directly:

```tsx title="app/shop-ui.tsx"
"use client";

import { createWidgetToolkit } from "generative-frame/assistant-ui";
import { defineCatalog } from "generative-frame/spec";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui";
import type {
  SpecComponentProps,
  SpecComponents,
} from "generative-frame/spec/react";
import { z } from "zod";

const catalog = defineCatalog({
  components: {
    ProductGrid: {
      description: "A grid of ProductCard children.",
      slots: ["default"],
    },
    ProductCard: {
      description: "One product. Emits `select` when the user picks it.",
      props: z.object({ sku: z.string(), highlight: z.boolean().optional() }),
      events: ["select"],
    },
  },
  actions: {
    add_to_cart: {
      description: "Adds the product `sku` to the cart.",
      params: z.object({ sku: z.string() }),
    },
  },
});

const components: SpecComponents = {
  ProductGrid: ({ children }) => (
    <div className="grid grid-cols-2 gap-3">{children}</div>
  ),
  ProductCard: ({
    props,
    emit,
  }: SpecComponentProps<{ sku: string; highlight?: boolean }>) => (
    <button type="button" onClick={() => emit("select")}>
      {props.sku}
      {props.highlight ? " (best match)" : ""}
    </button>
  ),
};

export const shopUI = createWidgetToolkit({
  spec: createSpecToolkit(catalog, {
    components,
    handlers: {
      add_to_cart: (params) =>
        fetch("/api/cart", { method: "POST", body: JSON.stringify(params) }),
    },
    specPrompt: { customRules: ["Show at most six products."] },
  }),
});
```

A component with no `slots` takes no children, and one with no `events` cannot trigger actions. For a two-way value, call `setProp(name, value)`; it writes back only when the spec bound that prop.

What the model writes is a flat spec, streamed as one JSON Patch operation per line:

```text
{"op":"add","path":"/root","value":"card"}
{"op":"add","path":"/state","value":{"guests":8}}
{"op":"add","path":"/elements/card","value":{"type":"Card","props":{"title":"Brisket"},"children":["count","amount"]}}
{"op":"add","path":"/elements/count","value":{"type":"Slider","props":{"label":"Guests","min":4,"max":20,"defaultValue":{"$bindState":"/guests"}}}}
{"op":"add","path":"/elements/amount","value":{"type":"Fact","props":{"label":"Raw weight","value":{"$calc":"number(${/guests} * 0.5, 1) + ' lb'"}}}}
```

`$state` reads state, `$bindState` binds both ways, `$calc` computes, `visible` shows an element on a condition, and `repeat` renders children per list item. The [spec mode page](https://www.assistant-ui.com/generative-frame/docs/spec-mode) has the full grammar. You rarely write it by hand; the catalog's guidance teaches it to the model.

Results of earlier tool calls are in state at `/tools/<toolName>/<n>`, newest first, so a spec can show a price straight from a search result.

## Spec mode without frames, and on React Native

On React Native the same imports resolve to native builds. Frames do not exist there, so register the spec tool alone. The web can do the same to leave out model-written HTML:

```tsx title="app/spec-only.tsx"
"use client";

import {
  Tools,
  useAssistantInstructions,
  type Toolkit,
} from "@assistant-ui/react";
import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui";

const { catalog, components } = toSpecCatalog();
const spec = createSpecToolkit(catalog, { components });

export const tools = Tools({
  toolkit: spec.entries({
    execution: "frontend",
    display: "standalone",
  }) as Toolkit,
});

const guidance = (spec.modules ?? [])
  .map((module) => module.guidance())
  .join("\n\n");

export function SpecInstructions() {
  useAssistantInstructions(guidance);
  return null;
}
```

On React Native, import `Tools` and `useAssistantInstructions` from `@assistant-ui/react-native` and drop the cast. The `copyText` action needs a clipboard module and a handler of yours there. Setup for Expo is in [react-native](../../react-native/SKILL.md).

## Run the tools on the server

Pass `execution: "backend"` when your server has to own the tools. The client toolkit then only renders:

```ts title="lib/widget-tools.ts"
import { jsonSchema } from "ai";
import {
  buildWidgetInstructions,
  createWidgetTools,
  toAISDKTools,
} from "generative-frame/tools";
import {
  SPEC_TOOL_RESULTS_RULE,
  createSpecTools,
  specGuidanceModule,
} from "generative-frame/spec/tools";
import { catalog } from "./catalog"; // toSpecCatalog(...), without "use client"

export async function widgetTools() {
  const customRules = [SPEC_TOOL_RESULTS_RULE];
  const all = createWidgetTools({
    extraTools: createSpecTools(catalog, { customRules }),
    modules: [specGuidanceModule(catalog, { customRules })],
  });
  const { preview_widget: _preview, ...tools } = all;
  return {
    tools: toAISDKTools(tools, { jsonSchema }),
    instructions: await buildWidgetInstructions(all),
  };
}
```

`preview_widget` needs a browser, so leave it out. `edit_widget` and spec patches build on earlier calls, and that history is in memory: in a stateless route, seed each request with `createWidgetTools({ registry: createWidgetRegistry(earlierWidgets) })` and the `specs` map of `createSpecTools`. Render errors reach the model only in frontend execution. Pass `toolResults: true` to `createSpecToolkit` on the client to match `SPEC_TOOL_RESULTS_RULE`.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| A library or font does not load | Its origin is not in the frame's `csp`, or the model was never told. Update `widget.csp` and `guidance` together |
| The widget never connects and times out | The shim domain is blocked by the network or by your page's `frame-src`. Allow `https://*.scf.auiusercontent.com`, or use `opaqueOrigin` |
| Colors do not match a Tailwind v4 theme | Tailwind aliases `--color-accent` to the muted accent. The toolkit handles it; for your own `<Widget>`, use `useAssistantUiThemeTokens` from `generative-frame/assistant-ui` |
| An action marked `confirm: true` always fails | `confirmAction` is missing from `createSpecToolkit` |
| The user's edits in a spec do not reach the model | State stays in the UI. The spec has to use `sendMessage` or `updateModelContext` |
