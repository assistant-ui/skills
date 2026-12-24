---
name: ink
description: "Builds terminal chat apps and coding agents with @assistant-ui/react-ink and @assistant-ui/react-ink-markdown. Use when creating a CLI chat (create --ink), rendering messages, tool calls, approvals, diffs or markdown in Ink, handling composer keys, Tab focus and slash commands, running an AI SDK agent inside the terminal process, or keeping threads on disk with createFileStorageAdapter. Also for porting a web chat to the terminal. For browsers use setup and elements; for phones use react-native."
license: MIT
---

# Ink

`@assistant-ui/react-ink` renders the assistant-ui runtime in a terminal through [Ink](https://github.com/vadimdemedes/ink). Runtimes, tools and state hooks are the ones from the web package. The interface is not: there is no DOM, no CSS and no ready-made `Thread` to install, so you compose Ink's `Box` and `Text` with the terminal primitives.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Choose where the model runs

| Situation | Runtime |
| --- | --- |
| The CLI calls the model itself, with the user's own key | `useChatRuntime` with `DirectChatTransport` and an AI SDK agent. No server. Shown below. |
| An AI SDK route already exists | `useChatRuntime` with `AssistantChatTransport` and an absolute URL |
| Another HTTP backend | `useDataStreamRuntime`, or `useLocalRuntime` with a `ChatModelAdapter` |

The last two are in [custom-backend](./references/custom-backend.md). Never ship your own API key inside a CLI. If the user has no key, use a server.

## Set up

```bash
npx assistant-ui@latest create --ink my-agent --force
```

Without `--force`, `create` stops with exit code 2 when a coding agent runs it; [setup](../setup/SKILL.md) explains when to pass it.

The generated app answers from a script in `src/scripted-adapter.ts`, not from a model. Replace that adapter with one of the runtimes above. For an existing project:

```bash
npm install @assistant-ui/react-ink @assistant-ui/react-ink-markdown ink react
npm install @assistant-ui/ai-sdk ai @ai-sdk/openai zod
npm install --save-dev tsx typescript @types/react
```

Use the current Ink, which needs Node 22. On Ink 6, Delete removes the character before the cursor, because Ink 6 reports both keys as one. The packages are ESM only: set `"type": "module"` and `"jsx": "react-jsx"`, and run the app with `npx tsx src/index.tsx`.

## A coding agent in one process

```ts title="src/agent.ts"
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { openai } from "@ai-sdk/openai";
import { isStepCount, tool, ToolLoopAgent } from "ai";
import { z } from "zod";

// The instructions alone do not keep the model inside the project.
function inProject(file: string) {
  const root = process.cwd();
  const target = path.resolve(root, file);
  if (target !== root && !target.startsWith(root + path.sep))
    throw new Error(`${file} is outside the current directory`);
  return target;
}

export const agent = new ToolLoopAgent({
  model: openai("gpt-6-luna"),
  instructions: "You are a coding assistant. Work in the current directory.",
  tools: {
    read_file: tool({
      description: "Read a text file.",
      inputSchema: z.object({ file: z.string() }),
      execute: async ({ file }) => readFile(inProject(file), "utf8"),
    }),
    write_file: tool({
      description: "Replace the content of a text file.",
      inputSchema: z.object({ file: z.string(), content: z.string() }),
      execute: async ({ file, content }) => {
        await writeFile(inProject(file), content);
        return `Wrote ${file}`;
      },
    }),
  },
  toolApproval: { write_file: "user-approval" },
  stopWhen: isStepCount(20),
});
```

```tsx title="src/app.tsx"
import { AssistantRuntimeProvider } from "@assistant-ui/react-ink";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import {
  DirectChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import { Box } from "ink";
import { agent } from "./agent.js";
import { Thread } from "./thread.js";

const transport = new DirectChatTransport({ agent });

export function App() {
  const runtime = useChatRuntime({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Box flexDirection="column" padding={1}>
        <Thread />
      </Box>
    </AssistantRuntimeProvider>
  );
}
```

```tsx title="src/thread.tsx"
import { useEffect, useRef, useState } from "react";
import {
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  LoadingPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  ToolCallPrimitive,
  useAuiState,
} from "@assistant-ui/react-ink";
import { MarkdownTextPrimitive } from "@assistant-ui/react-ink-markdown";
import { Box, Text, useFocusManager } from "ink";

function Message() {
  const role = useAuiState((s) => s.message.role);

  return (
    <MessagePrimitive.Root flexDirection="column" marginBottom={1}>
      <Text bold color={role === "user" ? "green" : "blue"}>
        {role === "user" ? "You" : "Agent"}
      </Text>
      <MessagePrimitive.Parts>
        {({ part }) => {
          if (part.type === "text") return <MarkdownTextPrimitive />;
          if (part.type === "reasoning")
            return <Text dimColor>{part.text}</Text>;
          if (part.type === "tool-call")
            return part.toolUI ?? <ToolCallPrimitive.Fallback {...part} />;
          return null;
        }}
      </MessagePrimitive.Parts>
      <ErrorPrimitive.Root>
        <ErrorPrimitive.Message color="red" />
      </ErrorPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

const renderMessage = () => <Message />;

function Composer() {
  const { activeId } = useFocusManager();
  const [mount, setMount] = useState(0);
  const hadFocus = useRef(false);

  useEffect(() => {
    if (activeId !== undefined) {
      hadFocus.current = true;
    } else if (hadFocus.current) {
      hadFocus.current = false;
      setMount((n) => n + 1);
    }
  }, [activeId]);

  return (
    <Box borderStyle="round" borderColor="gray" paddingX={1}>
      <ComposerPrimitive.Input
        key={mount}
        submitOnEnter
        placeholder="Message"
      />
    </Box>
  );
}

export function Thread() {
  return (
    <ThreadPrimitive.Root flexDirection="column">
      <AuiIf condition={(s) => s.thread.isEmpty}>
        <Text dimColor>Ask for a change in this project.</Text>
      </AuiIf>
      <ThreadPrimitive.Messages windowSize={10}>
        {renderMessage}
      </ThreadPrimitive.Messages>
      <LoadingPrimitive.Root gap={1}>
        <LoadingPrimitive.Spinner />
        <LoadingPrimitive.Text />
        <LoadingPrimitive.ElapsedTime />
      </LoadingPrimitive.Root>
      <Composer />
    </ThreadPrimitive.Root>
  );
}
```

```tsx title="src/index.tsx"
import { render } from "ink";
import { App } from "./app.js";

if (!process.stdin.isTTY) {
  console.error("Run this command in an interactive terminal.");
  process.exit(1);
}

render(<App />);
```

`read_file` runs without asking, so the model provider can see any file in the folder, `.env` included. Add it to `toolApproval` if that is too much. A `write_file` call shows its arguments with Allow and Deny. The user moves to one with Tab and presses Enter.

## Rules

- Render tool calls yourself. Without a renderer or a fallback, `MessagePrimitive.Parts` shows nothing for a tool call.
- Put text in `Text` and layout in `Box`. Ink throws for text outside of `Text`.
- Render `ErrorPrimitive` in the message. Otherwise a failed request leaves an empty answer.
- Pass `ThreadPrimitive.Messages` a stable function, defined outside of the component. A new one on every render redraws every message.
- Set `windowSize` for real use. When the live part is taller than the terminal, Ink repaints all of it on every token. Older messages are printed once into the scrollback and do not change after that.
- Print with `console.log` if you must. Ink moves it above the interface. `process.stdout.write` breaks the frame.

## Keys and focus

One element has the focus, and only it receives keys. The composer takes the focus when it mounts. Tab and Shift Tab move on, and buttons react to Enter and Space.

Escape removes the focus from everything. So does a focused button that disappears, such as Allow once it was pressed. What the user types then goes nowhere until the next Tab. The `Composer` above prevents that: when nothing has the focus, it mounts the input again, and `autoFocus` (on by default) takes the focus back. The draft stays, because it lives in the runtime.

The composer's keys, multiline input and slash commands are in [primitives](./references/primitives.md#composer).

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Failed to parse URL from /api/chat` | A terminal process has no origin | Pass an absolute URL to the transport |
| Enter does nothing | `submitOnEnter` is off by default, or a run is active and the runtime has no queue | Turn it on, and offer a way to stop |
| Keys have no effect after Escape or an approval | Nothing has the focus | The `Composer` above, or Tab |
| `Raw mode is not supported on the current process.stdin` | Input is piped, or there is no terminal | Check `process.stdin.isTTY` before `render` |
| A tool of the toolkit never runs with `useLocalRuntime` | That runtime leaves tools to the adapter | Run them in the adapter, see [custom-backend](./references/custom-backend.md#your-own-adapter) |
| An element from the assistant-ui registry fails to render | It targets the browser | Compose the terminal primitives |

## References

- [primitives](./references/primitives.md): every namespace with its parts, composer keys, slash commands, markdown, diffs, checklists, status bar.
- [hooks](./references/hooks.md): state, tools in one process, notifications, voice.
- [adapters](./references/adapters.md): threads on disk, titles, attachments from file paths, clipboard.
- [custom-backend](./references/custom-backend.md): HTTP backends, headers, your own adapter, threads on a server.
- [migration](./references/migration.md): bring an existing web chat to the terminal.

## Related skills

- [tools](../tools/SKILL.md): define tools and approvals.
- [runtime](../runtime/SKILL.md): the runtimes and adapters shared with the web.
- [streaming](../streaming/SKILL.md): protocols for a custom backend.
