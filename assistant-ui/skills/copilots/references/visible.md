# makeAssistantVisible

`makeAssistantVisible(Component, options)` returns a component whose rendered HTML is part of the system prompt, and that the model can optionally click or edit. It is the quickest way to expose UI you cannot restructure. When you own the state, an interactable or a context string is smaller and more reliable.

```tsx title="components/visible-controls.tsx"
"use client";

import type { ComponentProps } from "react";
import { makeAssistantVisible } from "@assistant-ui/react";

export const VisibleButton = makeAssistantVisible(
  (props: ComponentProps<"button">) => <button type="button" {...props} />,
  { clickable: true, settleDelayMs: 200 },
);

export const VisibleInput = makeAssistantVisible(
  (props: ComponentProps<"input">) => <input {...props} />,
  { editable: true, settleDelayMs: 0 },
);

export const VisibleOrder = makeAssistantVisible(
  (props: ComponentProps<"section">) => <section {...props} />,
);
```

**The wrapped component has to spread its props, `ref` included, onto one DOM element.** The wrapper finds the HTML through the ref and marks the element with `data-click-id` or `data-edit-id`. A component that picks out `onClick` and `children` and drops the rest exposes no HTML, and clicks on it return "Element not found". On React 18, wrap the inner component in `forwardRef`.

## Options

| Option | Default | Effect |
| --- | --- | --- |
| `clickable` | `false` | Adds a `click` tool that calls `.click()` on the element |
| `editable` | `false` | Adds an `edit` tool that sets the value and fires `input` and `change`. The marked element must itself be an `<input>` or `<textarea>`, not a wrapper around one |
| `settleDelayMs` | `2000` | How long the tool waits after acting, so the page can update before the model continues. Lower it for controls that respond at once |

## Nesting

Wrap the container once and the controls inside it. Only the outermost visible component sends HTML, and inner ones still get their click and edit tools:

```tsx
import { VisibleButton, VisibleOrder } from "@/components/visible-controls";

export function OrderPanel({ onRefund }: { onRefund: () => void }) {
  return (
    <VisibleOrder>
      <h2>Order 1042</h2>
      <VisibleButton onClick={onRefund}>Request refund</VisibleButton>
    </VisibleOrder>
  );
}
```

Separate outermost components each send their own HTML, so wrapping every row of a long list makes a long prompt.

## Requirements and limits

- The route has to forward both `system` and `tools`, and the runtime needs `sendAutomaticallyWhen`, as in [SKILL.md](../SKILL.md).
- The HTML is read when a request is built. After a click, the model sees the new page only through the next request, which `sendAutomaticallyWhen` triggers.
- `outerHTML` includes attributes and hidden elements. Do not wrap sections that hold tokens, private notes, or other users' data.
- A click runs at once, with no approval. For anything the user could regret, give the model a tool with an approval step instead: [tools](../../tools/SKILL.md).
- Pair it with a short instruction that says what the model may do with the controls.
