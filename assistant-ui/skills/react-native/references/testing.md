# Testing native elements

The copied elements run under Vitest in jsdom, with `react-native` aliased to `react-native-web`. That covers text, state and press handlers. It does not cover layout, gestures, keyboard behavior or the Metro bundle: check those on a simulator or device.

## Setup

```bash
npx expo install react-dom react-native-web
npm install --save-dev vitest jsdom
```

```ts title="vitest.config.ts"
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    extensions: [
      ".web.tsx",
      ".web.ts",
      ".web.jsx",
      ".web.js",
      ".mjs",
      ".js",
      ".mts",
      ".ts",
      ".jsx",
      ".tsx",
      ".json",
    ],
    alias: {
      "react-native": "react-native-web",
      "react-native-svg": resolve(
        "node_modules/react-native-svg/lib/module/ReactNativeSVG.web.js",
      ),
      "@": resolve("."),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["**/*.test.{ts,tsx}"],
    server: {
      deps: {
        inline: ["lucide-react-native", "react-native-svg", "uniwind"],
      },
    },
  },
});
```

The inlined packages ship native module formats that Vitest has to transform.

## Test with a real runtime

Mount a runtime over fixed messages and assert on the text. This tests your message component with the real store, without a backend:

```tsx title="components/chat.test.tsx"
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react-native";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Chat } from "./chat";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const onNew = vi.fn(async () => {});

function Provider({
  messages,
  children,
}: {
  messages: ThreadMessageLike[];
  children: ReactNode;
}) {
  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: (message) => message,
    onNew,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}

it("renders the conversation", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <Provider
        messages={[
          { id: "1", role: "user", content: "Hello" },
          { id: "2", role: "assistant", content: "Hi there" },
        ]}
      >
        <Chat />
      </Provider>,
    );
  });

  expect(container.textContent).toContain("Hi there");
  await act(async () => root.unmount());
});
```

To test one part of a message, wrap it in `MessageByIndexProvider index={0}` instead of rendering the whole thread.

## Mocks the kit needs

A kit element imports styling, icons and Expo modules. Mock what the file under test imports:

```tsx title="components/assistant-ui/elements/message-queue.test.tsx"
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MessageQueue } from "./message-queue";

vi.mock("uniwind", () => ({
  withUniwind: (Component: unknown) => Component,
  useCSSVariable: (names: string | string[]) =>
    Array.isArray(names) ? names.map(() => undefined) : undefined,
  useUniwind: () => ({ theme: "light" }),
}));

vi.mock("lucide-react-native", async () => {
  const React = await import("react");
  const Icon = () => React.createElement("svg");
  return { ArrowUpIcon: Icon, XIcon: Icon };
});

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

it("lists queued messages", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MessageQueue
        running="Writing the answer"
        queued={[{ id: "1", text: "Review the result" }]}
      />,
    );
  });

  expect(container.textContent).toContain("Review the result");
  await act(async () => root.unmount());
});
```

| Module | Imported by | Mock |
| --- | --- | --- |
| `uniwind` | Every element | As above |
| `lucide-react-native` | Any element with an icon | One stub per icon name the file imports |
| `expo-clipboard` | `thread`, `markdown-text` | `{ setStringAsync: vi.fn() }` |
| `expo-image-picker` | `attachment`, `thread` | `{ launchImageLibraryAsync: vi.fn() }` |
| `expo-image-manipulator` | `attachment`, `thread` | `{ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: "jpeg" } }` |

`react-native-web` drops `className` from `View`. To assert on a class, mock `View` with a `div` in that one test. The [testing page](https://www.assistant-ui.com/docs/react-native/testing) has such a mock, which also stubs `onLayout` and `measureInWindow` for `Thread`.
