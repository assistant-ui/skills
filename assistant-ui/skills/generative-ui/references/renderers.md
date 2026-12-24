# Renderers outside the tool path

Two cases where the UI is not drawn from a model tool call in the browser: your backend emits the tree as a message part, or the tree goes to Slack or Microsoft Teams. The converters are free of React, so a queue worker or webhook handler can import them.

## Contents

- [Two tree shapes](#two-tree-shapes)
- [Backend-emitted parts](#backend-emitted-parts)
- [Slack](#slack)
- [Microsoft Teams](#microsoft-teams)
- [Component mapping](#component-mapping)
- [Required fields and limits by platform](#required-fields-and-limits-by-platform)

## Two tree shapes

| | Vocabulary tree | `generative-ui` part |
| --- | --- | --- |
| Node | `{ "$type": "Card", "title": "Hi", "children": [] }` | `{ "component": "Card", "props": { "title": "Hi" }, "children": [] }` |
| Produced by | `present` calls, `specToUISpec`, the A2UI converter, your code | Your backend |
| Rendered by | `JSONGenerativeUI`, `toSlackBlocks`, `toAdaptiveCard` | `MessagePrimitive.GenerativeUI` with your allowlist |

Both packages export a type named `GenerativeUINode`. The one in `@assistant-ui/react` is the part's node; for a vocabulary tree built in code, import `UINode` from `@assistant-ui/generative-ui`.

A spec from spec mode becomes a vocabulary tree with `specToUISpec(spec, { state })` from `@assistant-ui/generative-ui/spec/tree`. It resolves conditions, repeats, and expressions for one state, and turns params that read a bound control into `$field` references. `state` defaults to `spec.state`.

## Backend-emitted parts

Use this when your own agent already emits `{ type: "generative-ui", spec: { root } }` parts, for example through `useExternalStoreRuntime`. The stock `Thread` returns nothing for that part type, so give it a renderer of your own:

```tsx title="components/generative-ui-part.tsx"
"use client";

import type { ReactNode } from "react";
import { MessagePrimitive } from "@assistant-ui/react";

const Card = ({
  title,
  children,
}: {
  title?: string;
  children?: ReactNode;
}) => (
  <section className="rounded-xl border p-4">
    <h3 className="font-semibold">{title}</h3>
    {children}
  </section>
);

const Stat = ({ label, value }: { label?: string; value?: string }) => (
  <p>
    {label}: <strong>{value}</strong>
  </p>
);

const components = { Card, Stat };

const Unknown = ({ component }: { component: string }) => (
  <code>unknown component: {component}</code>
);

export const GenerativeUIPart = () => (
  <MessagePrimitive.GenerativeUI components={components} Fallback={Unknown} />
);
```

Then add a case to the `MessagePrimitive.GroupedParts` switch of `AssistantMessage` in `components/assistant-ui/elements/thread.aui.tsx`:

```text
case "generative-ui":
  return <GenerativeUIPart />;
```

- The allowlist limits which components render, not their props. Every prop comes from the agent, so never pass one to `dangerouslySetInnerHTML`, and check `href` and `src` values.
- An unknown name throws `GenerativeUIRenderError` while rendering. Pass `Fallback`, or wrap the part in an error boundary.
- A part whose `spec` grows renders progressively. Nesting past 64 levels is dropped.
- `useChatRuntime` turns tool results into `tool-call` parts and never emits a `generative-ui` part. To draw a tree returned by one of your server tools, validate `part.result` in the `tool-call` case and pass it as `<MessagePrimitive.GenerativeUI spec={spec} components={components} />`. It appears when the tool finishes, not while it runs.
- `GenerativeUIRender`, with the same props plus a required `spec`, renders a tree outside a message.

## Slack

```ts title="lib/notify-slack.ts"
import { WebClient } from "@slack/web-api";
import { toSlackBlocks } from "@assistant-ui/generative-ui/slack";

const slack = new WebClient(process.env["SLACK_BOT_TOKEN"]);

export async function askForApproval(channel: string, orderId: string) {
  const { blocks, warnings } = toSlackBlocks({
    $type: "Card",
    title: `Order #${orderId}`,
    children: [{ $type: "Text", value: "Ready to ship." }],
    confirm: {
      label: "Approve",
      $action: { type: "approve_order", orderId },
    },
  });
  for (const warning of warnings)
    console.warn(warning.component, warning.detail);
  await slack.chat.postMessage({ channel, blocks, text: `Order #${orderId}` });
}
```

`toSlackBlocks(node, { surface: "modal" })` targets a modal, which allows 100 blocks instead of 50 and the native `alert` block. Conversion never throws. Each loss is a warning with a `code` of `clamped`, `dropped`, or `fallback`; styling props such as `gap` and `variant` are dropped silently.

Slack posts clicks to your interactivity URL. Verify the signature, answer within three seconds, and do the work afterwards:

```ts title="app/api/slack/interactions/route.ts"
import { createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { decodeBlockAction } from "@assistant-ui/generative-ui/slack";
import { approveOrder } from "@/lib/orders";

function isFromSlack(req: Request, body: string) {
  const timestamp = req.headers.get("x-slack-request-timestamp") ?? "";
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const expected = `v0=${createHmac(
    "sha256",
    process.env["SLACK_SIGNING_SECRET"]!,
  )
    .update(`v0:${timestamp}:${body}`)
    .digest("hex")}`;
  const given = req.headers.get("x-slack-signature") ?? "";
  return (
    given.length === expected.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  );
}

export async function POST(req: Request) {
  const body = await req.text();
  if (!isFromSlack(req, body)) return new Response(null, { status: 401 });

  const payload = JSON.parse(new URLSearchParams(body).get("payload") ?? "{}");
  const action = decodeBlockAction(
    payload.actions?.[0],
    payload.state?.values ?? payload.view?.state?.values,
  );
  if (action?.type === "approve_order") {
    after(() => approveOrder(String(action["orderId"])));
  }
  return new Response(null, { status: 200 });
}
```

- `decodeBlockAction` returns `undefined` for anything it cannot read. Pass the state values, or `$field` references fall back.
- **Only buttons carry a payload.** A control's `$action` arrives with its `type` and `$input` alone, so put ids on a button and read the controls with `$field`.
- `$input` is one value, not an object: a string for selects, radios, and text, an array for checkboxes, a number for a slider.
- Give every `Input` and `Slider` a `label`. Slack requires one, so without it the placeholder or the name shows instead.
- A button payload over 2,000 characters is dropped whole. Send an id and look the rest up.
- `fromSlackBlocks(blocks)` returns `{ nodes, warnings }`. It loses control names and turns every context line into a `Caption`.

## Microsoft Teams

```ts title="lib/teams.ts"
import type { TurnContext } from "botbuilder";
import {
  decodeSubmitData,
  toTeamsAttachments,
} from "@assistant-ui/generative-ui/teams";
import type { UINode } from "@assistant-ui/generative-ui";
import { approveOrder } from "./orders";

export async function sendTree(context: TurnContext, tree: UINode) {
  const { attachments, attachmentLayout } = toTeamsAttachments(tree);
  await context.sendActivity({
    attachments,
    ...(attachmentLayout ? { attachmentLayout } : {}),
  });
}

export async function onSubmit(context: TurnContext) {
  const action = decodeSubmitData(context.activity.value);
  if (action?.type === "approve_order") {
    await approveOrder(String(action["orderId"]));
  }
}
```

`toAdaptiveCard(node)` returns the bare `card` when you build the attachment yourself. Warnings add a fourth code, `advisory`, for output that is unchanged but may render poorly.

- **Every input on a card submits together**, keyed by `name`, so `$input` is always an object. Name every control, or it falls back to a generic key such as `input`.
- There is no change event. A control with its own `$action` gets an extra Submit button, so put the action on a `Form`, an `asForm` `Card`, or a card footer.
- A `Checkbox` arrives as `"true"` or `"false"`, and a `CheckboxGroup` as values joined by commas.
- A `Carousel` works only at the root, through `toTeamsAttachments`.
- Cards use Adaptive Cards 1.5. Teams on mobile supports 1.2, where a `Table` may not render.

## Component mapping

| Component | Slack | Teams |
| --- | --- | --- |
| `Header` | `header` block | Large bold `TextBlock` |
| `Text` | `section`; size, weight, and color are lost | `TextBlock` with nearest size and weight |
| `Caption`, `Badge` | `context` line | Small subtle `TextBlock` |
| `Markdown` | `markdown` block | `TextBlock`; Teams renders a subset, without headings, tables, or images |
| `Image` | `image` block | `Image`; a pixel `size` is dropped |
| `Divider` | `divider` block | A separator on the next element |
| `Spacer` | Nothing | Extra spacing on the next element |
| `Diagram` | Mermaid source in a code block | Mermaid source in monospace |
| `Map` | One linked line per place | One linked line per place |
| `Fact` | Merged into `section` fields | Merged into one `FactSet` |
| `Table` | `data_table` block | `Table` |
| `Chart` | "Chart omitted" note | "Chart omitted" note |
| `Citation` | Linked title, snippet, and source | The same, in a `Container` |
| `Alert` | `alert` block in a modal, otherwise an emoji title and text | Colored `Container` |
| `Icon` | Nothing | Nothing |
| `Card` | `card` block when it holds only an image, a text, a caption, and `confirm` or `cancel`; otherwise a header and its children inline | `Container`, with footer buttons beside it |
| `Carousel` | `carousel` block; a card with more than that is reduced to title and text | One attachment per card |
| `Col`, `Box` | Children inline | `Container` |
| `Row` | One `context` line when all children are `Badge` or `Caption`, otherwise children inline | `ColumnSet`; more than three columns warns |
| `Tabs` | Every panel in order under its label | Every panel in order under its label |
| `ListView`, `ListViewItem` | One `section` per item, with an Open button when it has an action | One `Container` per item, clickable when it has an action |
| `Steps`, `Timeline` | One `section` per entry | Text blocks per entry |
| `Form` | Children, then a Submit button | Children, then a Submit button |
| `Button` | `button`; only `primary` and `danger` styles | `Action.Submit`, unstyled |
| `Input` | `input` block; a password field becomes a note | `Input.Text`, passwords included |
| `Select` | `static_select` | Compact `Input.ChoiceSet` |
| `RadioGroup` | `radio_buttons` | Expanded `Input.ChoiceSet` |
| `CheckboxGroup` | `checkboxes` | Multi-select `Input.ChoiceSet` |
| `Checkbox` | `checkboxes` with one option | `Input.Toggle` |
| `Slider` | `number_input` | `Input.Number` |
| `DatePicker` | Date, time, or datetime picker; a datetime without an offset becomes two pickers | `Input.Date`, `Input.Time`, or both |

## Required fields and limits by platform

| Constraint | Web and Vue | Slack | Teams |
| --- | --- | --- | --- |
| `required` on `Input` | Browser validation | Enforced. An `Input` without `required: false` is also required | Enforced |
| `required` on other controls | Browser validation | Dropped with a warning | Enforced |
| `minLength` | Browser validation | Enforced | Dropped with a warning |
| `maxLength` | Browser validation | Enforced | Enforced |
| `min`, `max` on a number `Input` | Browser validation | Dropped with a warning | Dropped with a warning |
| `min`, `max` on a `DatePicker` | Browser validation | Dropped with a warning | Enforced; in `datetime` mode on the date only |
| `min`, `max` on a `Slider` | Enforced | Enforced | Enforced |

React Native blocks an invalid submission itself.

| Limit | Slack | Teams |
| --- | --- | --- |
| Message size | 50 blocks, 100 in a modal | 80,000 bytes, warned and never cut |
| Text | 3,000 characters per section | None applied |
| Buttons | 25 per actions block, labels of 75 characters | 6 primary, later ones move to the overflow menu |
| Options | 100 in a select, 10 radios or checkboxes | 100 |
| Table | 200 rows, 20 columns | 100 rows, 20 columns |
| Carousel | 10 cards | 10 cards |

Each converter stops at 200 children per level, 5,000 nodes, and 32 levels. More detail per component is in the docs for [Slack](https://www.assistant-ui.com/docs/tools/generative-ui-slack) and [Teams](https://www.assistant-ui.com/docs/tools/generative-ui-teams), including updating one message while a spec streams.
