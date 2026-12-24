# Test a React chat

Test your own parts against the real store, and replace only the model. Three seams cover most apps:

| You changed | Test | Replace |
| --- | --- | --- |
| A message, tool UI or composer | Component test in jsdom | The backend, with a scripted `ChatModelAdapter` |
| The chat route | Node test of the handler | The model, with a mock from `ai/test` |
| The whole flow | Browser test | The response of `/api/chat` |

Do not assert on class names or on the markup of the installed elements. Query by role and text, as a user would. For native components see [react-native](../../react-native/references/testing.md); for Vue, Solid and Svelte, [a client without a component](./vue-solid-svelte.md#test-without-a-component).

## Contents

- [Component tests](#component-tests)
- [Tool UI](#tool-ui)
- [The route](#the-route)
- [In a browser](#in-a-browser)

## Component tests

Install `vitest`, `jsdom`, `@testing-library/react` and `@testing-library/user-event`. jsdom has no `ResizeObserver`, which the thread viewport needs:

```ts title="vitest.setup.ts"
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);
```

```ts title="vitest.config.ts"
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: { environment: "jsdom", setupFiles: ["./vitest.setup.ts"] },
});
```

A scripted adapter answers without a network, whatever runtime the app uses:

```tsx title="components/chat.test.tsx"
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from "@assistant-ui/react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

const scripted: ChatModelAdapter = {
  async *run({ messages }) {
    const last = messages.at(-1)?.content[0];
    const text = last?.type === "text" ? last.text : "";
    yield { content: [{ type: "text", text: "Echo: " }] };
    yield { content: [{ type: "text", text: `Echo: ${text}` }] };
  },
};

function Chat() {
  const runtime = useLocalRuntime(scripted);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}

it("answers a message", async () => {
  const user = userEvent.setup();
  render(<Chat />);

  await user.type(screen.getByRole("textbox"), "hello{Enter}");

  expect(await screen.findByText("Echo: hello")).toBeTruthy();
});
```

Throw from `run` to test the error state. Scrolling and layout need a real browser.

## Tool UI

Give the runtime a finished conversation and assert on what it draws. No tool runs:

```tsx title="components/order-card.test.tsx"
import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
  defineToolkit,
  useLocalRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { OrderCard } from "./order-card";

const toolkit = defineToolkit({
  get_order: { type: "backend", display: "standalone", render: OrderCard },
});
const config = AuiConfig({ tools: Tools({ toolkit }) });

const initialMessages: ThreadMessageLike[] = [
  { role: "user", content: "Where is my order?" },
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "1",
        toolName: "get_order",
        args: { id: "42" },
        result: { status: "shipped" },
      },
    ],
  },
];

function Chat() {
  const runtime = useLocalRuntime(
    { run: async () => ({ content: [] }) },
    { initialMessages },
  );
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <Thread />
    </AssistantRuntimeProvider>
  );
}

it("shows the order status", async () => {
  render(<Chat />);
  expect(await screen.findByText(/shipped/)).toBeTruthy();
});
```

Without `display: "standalone"`, `Thread` puts the call in a collapsed group, and the test does not find it. Leave `result` out to test the loading state.

## The route

Take the model as a parameter, so that a test can pass a mock. Start the file with `// @vitest-environment node`:

```ts title="app/api/chat/model.mock.ts"
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

export const mockModel = (text: string) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "1" },
          { type: "text-delta", id: "1", delta: text },
          { type: "text-end", id: "1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  });
```

`await response.text()` then holds the events of the UI message stream. The mock records its calls in `doStreamCalls`, where you can check that instructions and tools reached the model.

## In a browser

Answer `/api/chat` in the test instead of calling a model:

```ts title="e2e/chat.spec.ts"
import { expect, test } from "@playwright/test";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";

test("shows the answer", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    const response = createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute: ({ writer }) => {
          writer.write({ type: "text-start", id: "1" });
          writer.write({ type: "text-delta", id: "1", delta: "Hello" });
          writer.write({ type: "text-end", id: "1" });
        },
      }),
    });
    await route.fulfill({
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });

  await page.goto("/");
  await page.getByRole("textbox").fill("Hi");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Hello")).toBeVisible();
});
```

The body arrives in one piece, so this does not test streaming or Stop. For those, point the app at a small server that writes slowly.
