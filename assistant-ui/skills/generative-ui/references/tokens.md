# Tokens and styling

The vocabulary renders plain HTML with `data-aui` attributes and no styles. The `generative-ui` element adds a stylesheet written against your shadcn theme variables, plus a library with a few better renderers.

## Contents

- [Install the styles](#install-the-styles)
- [Use the styled library](#use-the-styled-library)
- [Theme variables](#theme-variables)
- [Restyle one component](#restyle-one-component)
- [Token values](#token-values)

## Install the styles

```bash
npx shadcn@latest add @assistant-ui/generative-ui
```

This merges the vocabulary CSS and its theme variables into your global stylesheet and writes `components/assistant-ui/elements/generative-ui.tsx`. That file exports `styledGenerativeUILibrary`, which equals `defaultGenerativeUILibrary` except for three entries: `Markdown` renders GitHub-flavored Markdown, `Diagram` draws its Mermaid source, and `Map` draws an OpenStreetMap map. The last two bring `beautiful-mermaid` and `leaflet` into the app.

React Native ships its own look and ignores this stylesheet. It follows the device's light or dark mode.

## Use the styled library

In a client module, use it as the library:

```tsx title="app/catalog.tsx"
"use client";

import { toSpecCatalog } from "@assistant-ui/generative-ui/spec";
import { styledGenerativeUILibrary } from "@/components/assistant-ui/elements/generative-ui";

export const { catalog, components } = toSpecCatalog(styledGenerativeUILibrary);
```

`styledGenerativeUILibrary` is itself a `"use client"` module, so a `"use generative"` file may name it only inside an inline `render`. Override the three entries there and keep the rest of each default:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit } from "@assistant-ui/react";
import {
  JSONGenerativeUI,
  defaultGenerativeUILibrary,
  defineGenerativeComponents,
} from "@assistant-ui/generative-ui/react";
import { styledGenerativeUILibrary } from "@/components/assistant-ui/elements/generative-ui";

const markdown = defaultGenerativeUILibrary["Markdown"]!;
const diagram = defaultGenerativeUILibrary["Diagram"]!;
const map = defaultGenerativeUILibrary["Map"]!;

const generative = new JSONGenerativeUI({
  library: {
    ...defaultGenerativeUILibrary,
    ...defineGenerativeComponents({
      Markdown: {
        properties: markdown.properties,
        streamProperties: markdown.streamProperties,
        description: "A Markdown string, rendered as GitHub-flavored Markdown.",
        render: styledGenerativeUILibrary["Markdown"]!.render,
      },
      Diagram: {
        properties: diagram.properties,
        description: diagram.description,
        render: styledGenerativeUILibrary["Diagram"]!.render,
      },
      Map: {
        properties: map.properties,
        description: map.description,
        render: styledGenerativeUILibrary["Map"]!.render,
      },
    }),
  },
});

export default defineToolkit({
  present: generative.present({ display: "standalone" }),
});
```

## Theme variables

The stylesheet reads your shadcn variables (`--primary`, `--border`, `--radius`, `--chart-1` to `--chart-5`, and so on), so changing the theme changes the widgets. It adds three color variables with light and dark values, and a few optional sizes:

| Variable | Controls | Default |
| --- | --- | --- |
| `--aui-panel` | Card fill | A faint tint of the text color |
| `--aui-success`, `--aui-warning` | Alerts, deltas, and success states | Green and amber |
| `--aui-control-height` | Height of buttons and inputs | `2.5rem` |
| `--aui-control-font-size` | Text in buttons and inputs | `0.875rem` |
| `--aui-button-padding-x`, `--aui-field-padding-x` | Horizontal padding | `1.25rem`, `0.875rem` |
| `--aui-card-padding` | Padding inside a card | `1rem 1.125rem` |

## Restyle one component

Select on the attribute. Parts are named after the component, and most props appear as `data-aui-<prop>`:

```css
[data-aui="fact-value"] {
  font-variant-numeric: tabular-nums;
}

[data-aui="alert"][data-aui-tone="danger"] {
  border-width: 2px;
}

[data-aui="button"][data-aui-style="primary"] {
  border-radius: 9999px;
}
```

- `Button` exposes `buttonStyle` as `data-aui-style`.
- A `Card` gets `data-aui-surface` when it has a `background` or a footer.
- `Box` sizes and any `background` are inline styles, so attributes do not cover them.
- `[data-aui="root"]` wraps each `present` call. A `render_spec` call is wrapped in `[data-gf-spec]`, which also carries `data-gf-streaming` while the spec arrives.

To change markup rather than looks, replace the library entry: [vocabulary.md](./vocabulary.md#add-or-replace-a-component).

## Token values

`@assistant-ui/generative-ui` exports each list as a readonly array with a matching union type, so a custom component can accept the same values.

| Export | Values | Used by |
| --- | --- | --- |
| `TEXT_SIZES` | `sm`, `md`, `lg`, `xl`, `2xl`, `3xl` | `Text`, `Header` |
| `WEIGHTS` | `normal`, `medium`, `semibold`, `bold` | `Text` |
| `COLORS` | `emphasis`, `secondary`, `alpha-70`, `white`, `white-70`, `white-50` | `Text`, `Chart` |
| `IMAGE_SIZE_TOKENS` | `sm`, `md`, `lg` | `Image` |
| `ALIGNS` | `start`, `center`, `end` | `Row`, `Col` |
| `JUSTIFIES` | `start`, `center`, `end`, `between` | `Row` |
| `BUTTON_STYLES` | `primary`, `secondary`, `outline`, `ghost`, `danger` | `Button` |
| `ALERT_TONES` | `info`, `success`, `warning`, `danger` | `Alert` |
| `ICON_NAMES` | `sun`, `moon`, `cloud`, `rain`, `snow`, `wind`, `play`, `pause`, `check`, `x`, `star`, `heart`, `arrow-right`, `arrow-up-right`, `chevron-right`, `calendar`, `clock`, `map-pin`, `plane`, `truck`, `credit-card`, `user`, `search`, `bell` | `Icon` |
