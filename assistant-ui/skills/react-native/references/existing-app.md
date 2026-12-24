# Add chat to an existing app

For an Expo or bare app that keeps its own navigation, styles and data. The kit needs React Native 0.81 and React 19 or newer, because Uniwind does. On an older version, or without Tailwind, use [primitives](./primitives.md) with `StyleSheet` and skip to [Mount the thread](#mount-the-thread).

## Contents

- [Packages](#packages)
- [Bare React Native](#bare-react-native)
- [Uniwind](#uniwind)
- [Theme tokens](#theme-tokens)
- [Install the elements](#install-the-elements)
- [Mount the thread](#mount-the-thread)
- [Check it](#check-it)

## Packages

```bash
npx expo install @assistant-ui/react-native @assistant-ui/ai-sdk ai uniwind tailwindcss
```

`@assistant-ui/ai-sdk` and `ai` are only for an AI SDK backend. `@assistant-ui/core`, `store` and `tap` come along as dependencies, and each must resolve to one version: check with `npm ls @assistant-ui/core @assistant-ui/store @assistant-ui/tap` when state hooks throw although a provider is mounted.

## Bare React Native

The runtime and the primitives need nothing from Expo. The kit and a streaming response do:

- The kit imports `expo-clipboard`, `expo-image-picker` and `expo-image-manipulator`. Run `npx install-expo-modules@latest` first, or replace those imports in `thread.aui.tsx`, `markdown-text.tsx` and `attachment.aui.tsx` with your own clipboard and picker modules.
- React Native's `fetch` has no streaming body. Bundle with the Expo CLI (`npx expo start`), which adds the web stream globals, and pass `expo/fetch` to the transport on an older SDK. See [custom-backend](./custom-backend.md#streaming-fetch).
- `EXPO_PUBLIC_*` variables work only with Expo's tooling. Otherwise read the endpoint from your own config module.
- Take `getDefaultConfig` from `@react-native/metro-config` when the app does not use Expo's Metro config.

## Uniwind

```js title="metro.config.js"
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

module.exports = withUniwindConfig(getDefaultConfig(__dirname), {
  cssEntryFile: "./global.css",
  dtsFile: "./uniwind-types.d.ts",
});
```

`withUniwindConfig` must be the outermost wrapper. Import `./global.css` once in the entry file (`App.tsx` or `app/_layout.tsx`), and add `uniwind-types.d.ts`, which Metro writes on its first run, to `include` in `tsconfig.json`. Your `StyleSheet` screens keep working next to it.

## Theme tokens

The elements read sixteen `--color-*` tokens and the `--radius-*` scale. Fill in your theme's values:

```css title="global.css"
@import "tailwindcss";
@import "uniwind";

@theme {
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 10px;
  --radius-xl: 14px;
  --radius-2xl: 18px;
  --radius-3xl: 24px;
}

@layer theme {
  :root {
    @variant light {
      --color-background: #ffffff;
      --color-foreground: #09090b;
      --color-card: #ffffff;
      --color-card-foreground: #09090b;
      --color-primary: #18181b;
      --color-primary-foreground: #fafafa;
      --color-secondary: #f4f4f5;
      --color-secondary-foreground: #09090b;
      --color-muted: #f4f4f5;
      --color-muted-foreground: #71717a;
      --color-accent: #f4f4f5;
      --color-accent-foreground: #09090b;
      --color-destructive: #ef4444;
      --color-border: #e4e4e7;
      --color-input: #e4e4e7;
      --color-ring: #a1a1aa;
    }

    @variant dark {
      --color-background: #09090b;
      --color-foreground: #fafafa;
      --color-card: #18181b;
      --color-card-foreground: #fafafa;
      --color-primary: #e4e4e7;
      --color-primary-foreground: #18181b;
      --color-secondary: #27272a;
      --color-secondary-foreground: #fafafa;
      --color-muted: #27272a;
      --color-muted-foreground: #a1a1aa;
      --color-accent: #27272a;
      --color-accent-foreground: #fafafa;
      --color-destructive: #f87171;
      --color-border: #27272a;
      --color-input: #27272a;
      --color-ring: #71717a;
    }
  }
}
```

Declare the colors as `--color-*` directly. The `@theme inline { --color-background: var(--background) }` form of a web shadcn stylesheet resolves only on the web. The scheme follows the OS; an app with its own toggle also calls `Uniwind.setTheme("dark")` from `uniwind`.

## Install the elements

The shadcn CLI needs a `components.json`, and the files import each other through `@/`:

```json title="components.json"
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "global.css",
    "baseColor": "zinc",
    "cssVariables": true
  },
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "iconLibrary": "lucide"
}
```

```json title="tsconfig.json"
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": { "strict": true, "paths": { "@/*": ["./*"] } },
  "include": ["**/*.ts", "**/*.tsx", "uniwind-types.d.ts"]
}
```

Expo's Metro reads `paths`. A custom Metro or Babel setup needs the same alias there.

```bash
npx shadcn@latest add https://r.assistant-ui.com/native/thread.json https://r.assistant-ui.com/native/thread-list.json --yes
npx expo install --fix
```

[Elements](./elements.md) lists every item name and the `Thread` slots.

## Mount the thread

Keep your runtime if you have one: the elements read the store and never import a runtime. A control whose capability is missing renders disabled, so a runtime that implements only `onNew` still gives a working thread.

```tsx title="App.tsx"
import "./global.css";
import { AssistantRuntimeProvider } from "@assistant-ui/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { useAppRuntime } from "@/hooks/use-app-runtime";

export default function App() {
  const runtime = useAppRuntime();
  return (
    <SafeAreaProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <Thread />
      </AssistantRuntimeProvider>
    </SafeAreaProvider>
  );
}
```

- Put the provider above your navigator, not inside the chat screen, so a response keeps streaming while the user is on another screen.
- React Navigation and Expo Router already mount a `SafeAreaProvider`; add one only when nothing does.
- `Thread` fills its parent. A parent without a height, such as a `ScrollView`, collapses it.
- To keep your own input styles, pass a `ComposerInput` slot that renders `ComposerPrimitive.Input` with your `StyleSheet` styles, and give it a `maxHeight`.

## Check it

`npx expo export --platform web` compiles the whole app through Uniwind and is the quickest check that every import resolves (it needs `react-dom` and `react-native-web`). Then run on a device: keyboard, image picker and safe areas show their problems only there.
