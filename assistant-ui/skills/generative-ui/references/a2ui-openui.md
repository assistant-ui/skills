# A2UI and OpenUI

Two protocols from outside assistant-ui. With A2UI, your agent streams surfaces and assistant-ui draws them with the vocabulary. With OpenUI, the model writes OpenUI Lang and OpenUI's own components draw it.

## Contents

- [A2UI over AG-UI or A2A](#a2ui-over-ag-ui-or-a2a)
- [Send actions back to the agent](#send-actions-back-to-the-agent)
- [What the agent has to emit](#what-the-agent-has-to-emit)
- [Convert surfaces yourself](#convert-surfaces-yourself)
- [OpenUI](#openui)

## A2UI over AG-UI or A2A

`useAgUiRuntime` reads `ACTIVITY_SNAPSHOT` events with `activityType: "a2ui-surface"`, the form `@ag-ui/a2ui-middleware` emits. `useA2ARuntime` reads the same operations from agent messages, task snapshots, and artifacts. Each surface becomes one tool call named `present` with the id `a2ui:<surfaceId>`, so all you add is a renderer under the key `present`:

```tsx title="app/a2ui-toolkit.tsx"
"use client";

import { defineToolkit } from "@assistant-ui/react";
import {
  JSONGenerativeUI,
  defaultGenerativeUILibrary,
} from "@assistant-ui/generative-ui/react";

const generative = new JSONGenerativeUI({
  library: defaultGenerativeUILibrary,
});

export const toolkit = defineToolkit({
  present: generative.present({ display: "standalone" }),
});
```

Pass it to `Tools({ toolkit })`. This is a plain client module on purpose: the schema is not uploaded, so the model is not offered `present`, and no compiler or route change is needed.

Input values update the surface locally as the user types, and later snapshots from the agent keep those edits unless the agent changes the same path.

## Send actions back to the agent

An A2UI `Button` dispatches the type `a2ui:action`. On AG-UI, forward it with `useAgUiSendA2uiAction`. The hook reads the runtime, so register the toolkit in a component below `AssistantRuntimeProvider`:

```tsx title="app/A2uiTools.tsx"
"use client";

import { useMemo, type ReactNode } from "react";
import { AuiConfig, AuiProvider, Tools, useAui } from "@assistant-ui/react";
import { useAgUiSendA2uiAction } from "@assistant-ui/react-ag-ui";
import {
  JSONGenerativeUI,
  createActionRegistry,
  defaultGenerativeUILibrary,
} from "@assistant-ui/generative-ui/react";

export function A2uiTools({ children }: { children: ReactNode }) {
  const aui = useAui();
  const sendA2uiAction = useAgUiSendA2uiAction();
  const toolkit = useMemo(() => {
    const generative = new JSONGenerativeUI({
      library: defaultGenerativeUILibrary,
      actions: createActionRegistry({
        "a2ui:action": ({ payload }) => sendA2uiAction(payload),
        "a2ui:functionCall": ({ payload }) => {
          const args = payload["args"] as { url?: unknown } | undefined;
          if (payload["call"] !== "openUrl" || typeof args?.url !== "string")
            return;
          if (!/^https?:\/\//i.test(args.url)) return;
          window.open(args.url, "_blank", "noopener,noreferrer");
        },
      }),
    });
    return { present: generative.present({ display: "standalone" }) };
  }, [sendA2uiAction]);
  const config = AuiConfig({ tools: Tools({ toolkit }) });

  return (
    <AuiProvider extends={aui} config={config}>
      {children}
    </AuiProvider>
  );
}
```

- The action starts a run with no new user message. The agent reads it at `forwardedProps.a2uiAction.userAction`.
- `a2ui:functionCall` runs on the client only. The agent chose the URL, so check it before opening.
- This nested `Tools` hides renderers registered above it for its subtree. Do not register your main toolkit a second time here, because a repeated tool name throws.
- The A2A runtime draws surfaces but has no hook that sends actions back.

## What the agent has to emit

```json
{
  "type": "ACTIVITY_SNAPSHOT",
  "messageId": "surface-1",
  "activityType": "a2ui-surface",
  "replace": true,
  "content": {
    "a2ui_operations": [
      { "version": "v0.9", "createSurface": { "surfaceId": "s1" } },
      {
        "version": "v0.9",
        "updateComponents": {
          "surfaceId": "s1",
          "components": [
            { "id": "root", "component": "Card", "child": "total" },
            { "id": "total", "component": "Text", "text": { "path": "/total" } }
          ]
        }
      },
      {
        "version": "v0.9",
        "updateDataModel": { "surfaceId": "s1", "path": "/", "contents": { "total": "$42" } }
      }
    ]
  }
}
```

- Payloads from v0.9, v0.9.1, and v1.0 are accepted. The root component's id must be `root`.
- `replace: true` rebuilds the surfaces of that `messageId`. With `replace: false`, a snapshot whose `messageId` was already seen is ignored.
- Surfaces are keyed by `surfaceId`, so a later snapshot updates the same card in place. `deleteSurface` removes it.
- The `a2ui:` id prefix is reserved. Synthesized calls are left out of the history sent back to the agent.
- The middleware reports the action to the model as a `log_a2ui_event` tool call that `input.tools` does not declare. A backend that checks calls against that list has to allow it.
- `sendDataModel` is not supported. Bind the fields an action needs in its `context`.

The A2UI basic catalog maps onto the vocabulary: `Column` to `Col`, `TextField` to `Input`, `CheckBox` to `Checkbox`, `ChoicePicker` to `RadioGroup` or `CheckboxGroup`, `DateTimeInput` to `DatePicker`, `List` to `ListView`, and `Text` to `Markdown`, `Header`, or `Caption` by variant. Unknown components are skipped with a warning.

## Convert surfaces yourself

For A2UI over another transport, `@assistant-ui/generative-ui/a2ui` exports the pieces, free of React:

```ts title="lib/a2ui.ts"
import {
  applyA2uiOperations,
  convertSurfaceToUISpec,
  type A2uiState,
} from "@assistant-ui/generative-ui/a2ui";

const empty: A2uiState = new Map();

export function surfacesToTrees(operations: unknown, state = empty) {
  const next = applyA2uiOperations(state, operations);
  const trees = [...next.state].map(
    ([surfaceId, surface]) =>
      [surfaceId, convertSurfaceToUISpec(surface).spec] as const,
  );
  return { state: next.state, trees, warnings: next.warnings };
}
```

The converted tree is a vocabulary tree, so `renderGenerativeUI`, `toSlackBlocks`, and `toAdaptiveCard` all accept it.

## OpenUI

[`@openuidev/assistant-ui`](https://www.npmjs.com/package/@openuidev/assistant-ui) is published by OpenUI, and its [reference](https://www.openui.com/docs/api-reference/assistant-ui) owns the API. Choose it when the app already uses OpenUI's component kit. To build UI from your own components, use spec mode instead.

```bash
npm install @openuidev/assistant-ui @openuidev/react-ui @openuidev/react-lang @openuidev/react-headless zustand@^4.5.5
```

Version 0.2.2 declares a peer range of `@assistant-ui/react@^0.15.0`. If npm stops with `ERESOLVE` on 0.16, look for a newer release first, then fall back to `--legacy-peer-deps`.

```css title="app/globals.css"
@import "@openuidev/react-ui/layered/styles/index.css";
```

```tsx title="app/page.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  AuiConfig,
  Tools,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { OpenUIInstructions, openuiIntegration } from "@openuidev/assistant-ui";
import { shouldContinueAfterOpenUIPrompt } from "@openuidev/assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export default function Home() {
  const runtime = useChatRuntime({
    sendAutomaticallyWhen: shouldContinueAfterOpenUIPrompt,
  });
  const config = AuiConfig({
    tools: Tools({ toolkit: openuiIntegration.toolkit }),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <OpenUIInstructions />
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

The route is the generic one from [SKILL.md](../SKILL.md): it forwards the uploaded tools with `frontendTools` and passes `system` on, which carries the OpenUI Lang guide.

- `present_openui` shows an interface and ends the turn. `prompt_openui` waits until the user submits, and its result resumes the run.
- `sendAutomaticallyWhen` takes one predicate. `shouldContinueAfterOpenUIPrompt` resumes only after `prompt_openui`. If other browser tools must resume the run too, write one predicate that decides by tool name. Combining the two with `||` brings back an empty follow-up after every display-only call.
- `createOpenUIIntegration({ library, presentToolName, promptToolName })` builds a toolkit and matching instructions for your own OpenUI library. With a custom `promptToolName`, build the predicate with `createShouldContinueAfterOpenUIPrompt({ promptToolName })` as well.
