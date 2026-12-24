# Actions

A rendered button or control calls your code through an action. The model picks the action type and its payload; you register the handler. The two model-driven modes wire this differently.

| | Spec mode | `present` and `prompt_user` |
| --- | --- | --- |
| Declare | `actions` in `toSpecCatalog(library, { actions })` | `createActionRegistry({ type: handler })`, passed as `actions` to `JSONGenerativeUI` |
| Implement | `handlers` in `createSpecToolkit(catalog, { components, handlers })` | The same registry |
| Model writes | `"on": { "press": { "action": "approve_order", "params": { ... } } }` | `"_action": { "type": "approve_order", ... }` on the node |
| Handler gets | `(params, { state, elementId, trigger, kind })` | `({ payload })`, with the user's value under `payload.$input` |
| Model learns the action types | From the catalog | **Only from your instructions** |
| Payload check | Params are validated against the declared schema | None. Validate in the handler |
| Handler's return value | Ignored | The tool result, for `prompt_user` only |

## Contents

- [Events and values](#events-and-values)
- [Spec mode](#spec-mode)
- [Present mode](#present-mode)
- [Wait for the user with prompt_user](#wait-for-the-user-with-prompt_user)
- [Send field values without a form](#send-field-values-without-a-form)
- [Safety](#safety)

## Events and values

| Component | Spec event | Value (`$event` in spec mode, `$input` in `present`) |
| --- | --- | --- |
| `Button`, `ListViewItem` | `press` | None |
| `Select`, `RadioGroup` | `change` | The option's `value` |
| `CheckboxGroup` | `change` | Array of the checked values |
| `Checkbox` | `change` | Boolean |
| `Slider` | `change` | Number, once the adjustment ends |
| `DatePicker` | `change` | String, once per committed value: a pick, or a typed value on blur or Enter |
| `Input` | `submit` | String, on Enter outside a form (Ctrl or Cmd+Enter when `multiline`) |
| `Form` | `submit` | Object of every named control's value |
| `Card` | `confirm`, `cancel` | With `asForm`, `confirm` carries the object of named values. Otherwise none. `cancel` never carries values |

Inside a `Form` or an `asForm` `Card`, put the action on the form or card and a `submit: true` button inside it. A submit button never fires an action of its own.

## Spec mode

Declare each action with a JSON Schema (or zod schema) for its params, so the model sees it and bad params are rejected before your handler runs:

```tsx title="app/orders-ui.tsx"
"use client";

import { createWidgetToolkit } from "generative-frame/assistant-ui";
import { createSpecToolkit } from "generative-frame/spec/assistant-ui";
import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { styledGenerativeUILibrary } from "@/components/assistant-ui/elements/generative-ui";
import { confirmInDialog } from "@/lib/confirm";
import { loadOrders, refundOrder } from "@/lib/orders";

const { catalog, components } = toSpecCatalog(styledGenerativeUILibrary, {
  actions: {
    load_orders: {
      description: "Loads orders for `range` into `/orders`.",
      params: { type: "object", properties: { range: { type: "string" } } },
    },
    refund_order: {
      description: "Refunds the order in `orderId`.",
      params: {
        type: "object",
        properties: { orderId: { type: "string" } },
        required: ["orderId"],
      },
      confirm: true,
    },
  },
});

export const ordersUI = createWidgetToolkit({
  spec: createSpecToolkit(catalog, {
    components,
    handlers: {
      load_orders: async (params, { state }) => {
        state.set("/orders", await loadOrders(String(params["range"] ?? "7d")));
      },
      refund_order: (params) => refundOrder(String(params["orderId"])),
    },
    confirmAction: ({ action, params }) => confirmInDialog(action, params),
  }),
});
```

- `state.set(path, value)` writes the spec's state at a JSON Pointer, and every element bound to that path updates. This is how a handler shows a result, since its return value is ignored.
- `confirm: true` makes the action wait for `confirmAction`, which shows your own dialog and returns `true` or `false`. Without `confirmAction` the action fails. The model cannot set or remove the gate.
- An `on` list runs in order and stops at the first action that fails.
- Four actions are built in and cannot be redeclared: `setState`, `sendMessage` (puts text in the composer for the user to send), `updateModelContext` (adds what the user chose to the system prompt of later requests), and `copyText` (web and Vue). An entry of the same name in `handlers` replaces the default.

The user's edits in a rendered spec are saved on its tool call and restored after a reload when the runtime stores tool interactions with the thread. The model does not see them unless the spec uses `sendMessage` or `updateModelContext`.

## Present mode

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import {
  JSONGenerativeUI,
  createActionRegistry,
  defaultGenerativeUILibrary,
} from "@assistant-ui/generative-ui/react";

const generative = new JSONGenerativeUI({
  library: defaultGenerativeUILibrary,
  actions: createActionRegistry({
    add_to_cart: async ({ payload }) => {
      await fetch("/api/cart", {
        method: "POST",
        body: JSON.stringify({ sku: payload["sku"], size: payload["$input"] }),
      });
    },
  }),
});

export default defineToolkit({
  present: generative.present({ display: "standalone" }),
});
```

The tool schema does not list registered action types, `_action`, or `$field`, so describe them to the model:

```tsx title="app/PresentInstructions.tsx"
"use client";

import { useAssistantInstructions } from "@assistant-ui/react";

export function PresentInstructions() {
  useAssistantInstructions(`In the present tool, a Button or control may carry
"_action": { "type": "add_to_cart", "sku": "<sku from search_products>" }.
Use no other action type.`);
  return null;
}
```

Without a registry the tree still renders and every action is a no-op. An unregistered type does nothing and logs a warning in development. The keys in `payload` are the model's, and `$input` never overwrites them.

Set `undoable: true` on a `Button` for sends and deletes: it waits five seconds with an Undo control before firing. It has no effect on a `submit` button, or on Slack and Teams.

## Wait for the user with prompt_user

`generative.promptUser()` defines a human tool. The run pauses until a handler returns something other than `undefined`; that value becomes the tool result, and `sendAutomaticallyWhen` resumes the run. A handler that returns nothing leaves the call waiting, so return a value from each action the model may use here:

```ts
import { createActionRegistry } from "@assistant-ui/generative-ui/react";

const actions = createActionRegistry({
  submit_answers: ({ payload }) => payload["$input"] ?? {},
  skip_question: () => ({ skipped: true }),
});
```

After the answer, the controls lock and show the submitted values. Values from a `Form` or an `asForm` `Card` are restored after a reload; a value from a single control is not. `present` never produces a tool result from an action.

## Send field values without a form

In `present`, any value inside `_action` can be a reference to a named control, read when the action fires:

```json
{
  "_type": "Col",
  "children": [
    { "_type": "Input", "name": "note", "defaultValue": "Leave at the door" },
    {
      "_type": "Button",
      "label": "Save",
      "_action": { "type": "save_note", "note": { "$field": "note", "fallback": "" } }
    }
  ]
}
```

The reference reads the nearest enclosing `Form` or `asForm` `Card`, or else the whole tree. Without a value it becomes `fallback`, or is dropped. In spec mode, bind the control and read the state instead: `"defaultValue": { "$bindState": "/note" }` on the `Input`, and `{ "$state": "/note" }` in the button's `params`.

A custom component that dispatches its own action resolves references with `resolveFieldReferences(action, fields)` from `@assistant-ui/generative-ui`; otherwise each one becomes its fallback.

## Safety

- The model writes the payload. Authorize on the server with the signed-in user, never with an id or price from the payload alone.
- A click shows that the user pressed a button the model labeled. For anything hard to reverse, confirm in your own UI: `confirm: true` in spec mode, or a dialog inside the handler in `present`.
- Handlers in a `"use generative"` file are bundled for the server as well. Call an API route from them instead of importing browser-only code.
