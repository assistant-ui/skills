# Vocabulary

`defaultGenerativeUILibrary` has 35 components, shared by spec mode, `present`, and the Slack and Teams converters. Each entry is a zod schema for the props, a description the model reads, and a render function that outputs semantic HTML with `data-aui` attributes.

Import it from `@assistant-ui/generative-ui/react` for the web, `@assistant-ui/generative-ui/spec` on React Native, or `@assistant-ui/generative-ui/vue` for Vue. The component names and props are the same in all three.

## Contents

- [Node shape](#node-shape)
- [Components](#components)
- [Controls and form constraints](#controls-and-form-constraints)
- [Value formats](#value-formats)
- [Add or replace a component](#add-or-replace-a-component)
- [Read a tree back](#read-a-tree-back)

## Node shape

In a `present` or `prompt_user` call, a node is flat: `_type` names the component, `children` nests, and every other key is a prop.

```json
{
  "_type": "Card",
  "title": "Q3 revenue",
  "children": [
    {
      "_type": "Row",
      "children": [
        { "_type": "Fact", "label": "Bookings", "value": "$1.2M", "delta": "+18%" },
        { "_type": "Fact", "label": "Churn", "value": "2.1%", "delta": "-0.4%", "upIsGood": false }
      ]
    }
  ]
}
```

`_type`, `_key` (a stable identity for a list item), and `_action` are reserved, as is every key that starts with `$`. Models write `_type` because Anthropic rejects `$` in tool schemas; trees you build in code use `$type`, `$key`, and `$action`, which is what the `UIElement` type describes. Every consumer accepts both spellings.

In spec mode the same component is an element with separate `props`, and children are element ids: `{ "type": "Fact", "props": { "label": "Bookings", "value": "$1.2M" } }`.

## Components

A `?` marks an optional prop. Display text such as titles, labels, and values may also be a number. Token names such as text sizes are listed in [tokens.md](./tokens.md).

| Component | Props | Notes |
| --- | --- | --- |
| `Header` | `text`, `size?` | Section heading. `size` is a text size, `lg` by default |
| `Text` | `value`, `size?`, `weight?`, `color?` | `size` defaults to `md`. Streams |
| `Caption` | `value` | De-emphasized text. Streams |
| `Markdown` | `value` | Plain text until you supply a renderer. Streams |
| `Image` | `src`, `alt`, `size?`, `round?` | `size` is `sm`, `md`, `lg`, or pixels. `round` crops to a circle |
| `Divider` | `flush?` | Horizontal rule |
| `Diagram` | `code`, `title?` | Mermaid source, shown as text until you supply a renderer |
| `Map` | `places`, `route?` | `places` are `{ label, lat, lng, detail? }`. A list of links until you supply a renderer. Places with invalid coordinates are skipped |
| `Fact` | `label`, `value`, `delta?`, `trend?`, `upIsGood?` | Key figure. `trend` is `up`, `down`, or `flat`, and is inferred from the sign of `delta` when absent. `upIsGood` defaults to true |
| `Badge` | `value`, `variant?` | Short tag. `variant` is a free string exposed as `data-aui-variant` |
| `Table` | `columns?`, `rows?`, `sortable?` | See [formats](#value-formats) |
| `Chart` | `variant`, `data?`, `series?`, `stacked?`, `showAxis?`, `showLegend?`, `color?` | `variant` is `bar`, `line`, `sparkline`, or `area`. `series` wins over `data` |
| `Citation` | `title`, `url?`, `source?`, `snippet?` | A source card. Only `http` and `https` links open. `source` defaults to the link's domain |
| `Alert` | `title?`, `description?`, `tone?` | `tone` is `info` (default), `success`, `warning`, or `danger` |
| `Icon` | `name`, `size?` | One of 24 glyphs. `size` is `sm`, `md` (default), or `lg` |
| `Card` | `title?`, `padding?`, `background?`, `asForm?`, `confirm?`, `cancel?` | A panel. `confirm` and `cancel` are footer buttons, `{ label, _action? }`. A `background` turns the text white. Do not nest cards |
| `Col` | `gap?`, `align?` | Vertical stack. `align` is `start`, `center`, or `end` |
| `Row` | `gap?`, `align?`, `justify?` | Horizontal row. `justify` is `start`, `center`, `end`, or `between` |
| `Box` | `width?`, `height?`, `radius?`, `background?` | Generic container styled inline. `radius` is pixels or `full` |
| `Spacer` | none | Pushes neighbors apart |
| `Tabs` | `tabs`, `label?` | One child per entry in `tabs`, in order. Hidden panels stay mounted, so their controls keep their values |
| `Carousel` | `label?` | Horizontal scroller of up to 10 `Card` children |
| `ListView` | none | Container for `ListViewItem` rows |
| `ListViewItem` | none | A row. Clickable and keyboard-activatable when it carries an action |
| `Steps` | `steps` | Numbered `{ title, detail? }` entries. An entry without a title is skipped |
| `Timeline` | `items` | `{ time, title, detail? }` entries. An entry without a title is skipped |
| `Form` | `gap?` | Collects its named controls on submit |
| `Button` | `label`, `buttonStyle?`, `block?`, `submit?`, `undoable?` | `buttonStyle` is `primary`, `secondary`, `outline`, `ghost`, or `danger` |
| `Input` | `inputType?`, `placeholder?`, `multiline?`, `label?`, `name?`, `defaultValue?`, `required?`, `minLength?`, `maxLength?`, `min?`, `max?` | `inputType` is `text` (default), `password`, or `number`. `multiline` applies to text only |
| `Select` | `options`, `placeholder?`, `label?`, `name?`, `defaultValue?`, `required?` | `options` are `{ label, value }` |
| `DatePicker` | `inputType?`, `value?`, `min?`, `max?`, `label?`, `name?`, `required?` | `inputType` is `date` (default), `datetime`, or `time`. The initial value is `value`, not `defaultValue` |
| `Checkbox` | `label`, `name?`, `required?`, `defaultChecked?`, `variant?` | `variant` is `checkbox` or `switch` |
| `RadioGroup` | `options`, `name?`, `label?`, `defaultValue?`, `required?` | `options` are `{ label, value, description? }` |
| `CheckboxGroup` | `options`, `name?`, `label?`, `defaultValue?`, `progress?`, `required?` | `options` as for `RadioGroup`: `{ label, value, description? }`. `defaultValue` is an array. `progress` shows a count and a bar |
| `Slider` | `min`, `max`, `step?`, `defaultValue?`, `unit?`, `label?`, `name?` | `step` defaults to 1. `defaultValue` falls back to `min` |

`gap` and `padding` count 4px units from 0 to 8.

## Controls and form constraints

| Control | Value sent | Constraints a form enforces |
| --- | --- | --- |
| `Input` text or password | string | `required`, `minLength`, `maxLength` |
| `Input` number | string, such as `"12.5"` | `required`, `min`, `max` |
| `Select` | string | `required` |
| `DatePicker` | string | `required`, `min`, `max` |
| `Checkbox` | boolean | `required` means it must be checked |
| `RadioGroup` | string | `required` |
| `CheckboxGroup` | array of strings | `required` means at least one is checked |
| `Slider` | number | `min` and `max` by construction. It takes no `required` |

- **A control without a `name` is left out of the form's values.** The logical name is also the key for `$field` references.
- `minLength` and `maxLength` are ignored on a number input, and `min` and `max` on a text input.
- `label` on `Input`, `Select`, `DatePicker`, `RadioGroup`, and `CheckboxGroup` is an accessible name on the web, not visible text. Put a `Text` or `Caption` above the control when the user needs to see it. `Checkbox` and `Slider` draw their label.
- Constraints stop a `Form` or an `asForm` `Card` from submitting. A control that fires its own action is not validated, so check values again in the handler.
- A control resets when a re-render changes its initial value, and otherwise keeps what the user entered.

Slack and Teams enforce only some of these; see [renderers.md](./renderers.md#required-fields-and-limits-by-platform).

## Value formats

- **Table columns** are `{ label, align?, format? }`, and `rows` is an array of arrays in column order. `align` is `start` or `end`. `format` is `{ kind, currency?, decimals? }` with `kind` `number`, `currency`, `percent`, or `date`. A percent takes a fraction, so `0.25` renders as 25%. A currency needs a `currency` code. A value the format cannot apply to stays raw text.
- **Chart data** is `[{ label?, value }]`. `series` is `[{ label?, color?, data }]`. `stacked` affects bar and area only. `color` accepts only the `Text` color tokens.
- **DatePicker values** are `YYYY-MM-DD`, `HH:mm` with optional seconds, or `YYYY-MM-DDTHH:mm` with optional seconds and offset. A datetime with `Z` or an offset is shown in the viewer's time zone and submitted in the original offset; one without an offset is submitted unchanged.
- **Box sizes** are pixels or CSS lengths. `background` on `Box` and `Card` accepts colors and gradients; values that load a resource, such as `url(...)`, are ignored.

## Add or replace a component

Give each component a `description`, a zod object for `properties`, and a `render` function. In a client module, such as the one that builds a spec catalog, write a plain object:

```tsx title="app/library.tsx"
"use client";

import { z } from "zod";
import {
  defaultGenerativeUILibrary,
  type GenerativeUIComponent,
} from "@assistant-ui/generative-ui/react";
import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { Stars } from "@/components/stars";

const Rating: GenerativeUIComponent = {
  description: "A star rating from 1 to 5 that the user can change.",
  properties: z.object({ value: z.number().describe("Stars, from 1 to 5.") }),
  events: ["rate"],
  slots: [],
  render: ({ value, $bindings, $dispatch }) => (
    <Stars
      value={value}
      onChange={(stars: number) => {
        $bindings?.value?.(stars);
        $dispatch?.({ type: "rate", $input: stars });
      }}
    />
  ),
};

export const { catalog, components } = toSpecCatalog({
  ...defaultGenerativeUILibrary,
  Rating,
});
```

Leave the type parameter of `GenerativeUIComponent` off, as above. With one, TypeScript cannot infer the props of `render`.

In a `"use generative"` file, wrap your components in `defineGenerativeComponents`, which lets the compiler drop each `render` from the server build:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import {
  JSONGenerativeUI,
  defaultGenerativeUILibrary,
  defineGenerativeComponents,
} from "@assistant-ui/generative-ui/react";
import { z } from "zod";
import { WeatherCard } from "@/components/weather-card";

const generative = new JSONGenerativeUI({
  library: {
    ...defaultGenerativeUILibrary,
    ...defineGenerativeComponents({
      Weather: {
        description: "Shows the weather for a `get_weather` result.",
        properties: z.object({
          id: z.string().describe("The `id` that `get_weather` returned."),
        }),
        render: (props) => <WeatherCard {...props} />,
      },
    }),
  },
});

export default defineToolkit({
  present: generative.present({ display: "standalone" }),
});
```

There, a `"use client"` module such as `WeatherCard` may appear only inside an inline `render`. Naming it in a spread, a top-level constant, `properties`, or `description` pulls it into the server build and breaks the schema. `defineGenerativeComponents` throws when it runs in a file the compiler did not process.

`render` receives the props plus these injected keys:

| Key | Meaning |
| --- | --- |
| `children` | Rendered children |
| `$status` | `"done"`, or `"streaming"` when the entry sets `streamProperties: true` and arguments are still arriving. Props are partial while streaming |
| `$action`, `$dispatch` | The node's action, and the function that fires it. In `present`, `$dispatch` exists only when you passed `actions` |
| `$bindings` | Spec mode only: a setter per prop the spec binds with `$bindState` |
| `$slots` | Spec mode only: named slots other than `default` |
| `$imageOrigins` | The `imageOrigins` you configured. A component that renders images has to check it |

Rules that prevent surprises:

- Pass an id and load the data in the component rather than asking the model to copy a large result into props.
- Avoid reusing a built-in prop name with a different type. `present` merges all props into one schema, so the model sees every alternative for a shared name.
- Prop names have to match `^[a-zA-Z0-9_.-]{1,64}$`, or Anthropic models reject the whole tool.
- `events` and `slots` matter only to spec mode. Declaring either on a built-in component replaces its events, slots, and description, so write a new `description` too. An entry with no `slots` accepts children; `slots: []` accepts none.
- To limit what the model can use, build the library from the entries you want instead of spreading the default. A smaller vocabulary also shortens the schema on every request.

## Read a tree back

`generativeUIToJSX(node, { pretty, escape })` from `@assistant-ui/generative-ui/react` prints a tree as JSX-like text for a "view source" panel. By default text is emitted verbatim; `escape: true` makes it safe to paste into a file. `renderGenerativeUI(node, library, context?)` renders a tree outside a tool call.
