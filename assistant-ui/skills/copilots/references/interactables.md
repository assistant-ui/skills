# Interactables

An interactable is component state that the user and the model both read and write. You render it like `useState`. The model edits it through a generated `update_<name>` tool, and user edits reach the model as a snapshot on the next message.

Every export here starts with `unstable_` and can change in any release.

## Contents

- [Two scopes](#two-scopes)
- [Setup](#setup)
- [App-scoped state](#app-scoped-state)
- [Thread-scoped tools](#thread-scoped-tools)
- [Artifacts](#artifacts)
- [Versions](#versions)
- [Schema rules](#schema-rules)
- [Persistence](#persistence)
- [Side effects](#side-effects)
- [Gotchas](#gotchas)

## Two scopes

| | App-scoped | Thread-scoped |
| --- | --- | --- |
| Created by | You, by mounting `unstable_useInteractable` | The model, by calling a tool made with `unstable_interactableTool` |
| Shown | Where you mount it | In the message, and in a panel if you add one |
| Instance id | Your `id` | The creating call's `toolCallId` |
| Shared across threads | Yes | No |
| Survives a reload | With a persistence adapter | When the thread's history is stored |
| Examples | Task board, filters, settings | Notepad, email draft, artifact |

## Setup

1. Add the scope to the provider: `AuiConfig({ unstable_interactables: unstable_Interactables() })`.
2. Set `sendAutomaticallyWhen` on the runtime. The update tool runs in the browser, and the chat stops after an edit without it.
3. In the route, forward `tools` and wrap the messages in `unstable_injectInteractableContext`, because `convertToModelMessages` drops the metadata that carries the snapshots.

The provider and route in [SKILL.md](../SKILL.md) do all three. On a backend without the AI SDK, read snapshots with `unstable_getInteractableSnapshots(message)` and turn each into text with `unstable_formatInteractableSnapshot(entry)`, both from `@assistant-ui/react`. LangGraph, LangChain, Google ADK, and A2A never upload the update tool, so the model cannot edit an interactable there.

## App-scoped state

```tsx title="components/task-board.tsx"
"use client";

import { unstable_useInteractable as useInteractable } from "@assistant-ui/react";
import { z } from "zod";

const taskBoardSchema = z.object({
  tasks: z.array(
    z.object({ id: z.string(), title: z.string(), done: z.boolean() }),
  ),
  selectedId: z.string().nullable(),
});

type TaskBoardState = z.infer<typeof taskBoardSchema>;

const initialState: TaskBoardState = { tasks: [], selectedId: null };

export function TaskBoard() {
  const [state, { setState }] = useInteractable("taskBoard", {
    id: "taskBoard",
    description:
      "The user's task board. New tasks need a title and done=false. selectedId is the focused task.",
    stateSchema: taskBoardSchema,
    initialState,
  });

  const toggle = (id: string) =>
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((task) =>
        task.id === id ? { ...task, done: !task.done } : task,
      ),
    }));

  return (
    <ul>
      {state.tasks.map((task, index) => (
        <li key={task.id ?? `new-${index}`}>
          <label>
            <input
              type="checkbox"
              checked={task.done ?? false}
              onChange={() => toggle(task.id)}
            />
            {task.title}
          </label>
        </li>
      ))}
    </ul>
  );
}
```

- `setState` replaces the whole value, like `useState`, so spread `prev`.
- Edits stream in token by token. An item the model is still adding has no `id` and may lack fields, hence the fallbacks above.
- Read or write the same state elsewhere with `unstable_useInteractableState<TaskBoardState>("taskBoard")`, which returns `[state, { setState }]`, with `state` undefined until the owner mounts. Register each id once.
- Selection is ordinary state, such as `selectedId`. The model changes focus by updating it.
- The tool exists only while the component is mounted. Unmounting keeps the state in memory for the next mount, but the model loses access, so keep a hidden mount for a panel the user can close.
- Several components may share a name with different ids. They share one tool, and the model addresses each by id. The model cannot create or remove your components, so for a list it manages, use one interactable that holds an array.

## Thread-scoped tools

Define the tool in a toolkit. The key is the name the model calls, and the call's arguments become the first state:

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit, unstable_interactableTool } from "@assistant-ui/react";
import { z } from "zod";
import { Notepad } from "@/components/notepad";

export default defineToolkit({
  notepad: unstable_interactableTool({
    description: "A notepad with a draft the user can read and edit.",
    stateSchema: z.object({ title: z.string(), content: z.string() }),
    render: ({ state, setState, version, streaming }) => (
      <Notepad
        value={version && !version.isLatest ? version.state : state}
        onChange={setState}
        readOnly={streaming || (version ? !version.isLatest : false)}
      />
    ),
  }),
});
```

Register it next to the scope with `tools: Tools({ toolkit })`. This is a compiled toolkit, so the client does not upload the schema of `notepad`, and the route has to import the toolkit through `AISDKToolkit`. Without the directive, the same entry works in a client module and is uploaded.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  AISDKToolkit,
  unstable_injectInteractableContext as injectInteractableContext,
} from "@assistant-ui/ai-sdk";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";
import toolkit from "@/app/toolkit";

const aiToolkit = new AISDKToolkit({ toolkit });

export async function POST(req: Request) {
  const { messages, system, tools } = await req.json();
  const aiSDKTools = await aiToolkit.tools({ frontend: tools });

  const result = streamText({
    model: openai("gpt-6-luna"),
    instructions: system,
    messages: await convertToModelMessages(
      injectInteractableContext(messages),
      {
        tools: aiSDKTools,
      },
    ),
    tools: aiSDKTools,
    stopWhen: isStepCount(10),
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

- One `render` draws the creating call and every later `update_notepad` call. While `streaming` is true, fields can be missing, `version` is undefined, and `setState` does nothing on the creating call.
- Each call creates its own instance. Nothing else is needed for several notepads in one thread.
- In a `"use generative"` file, pass an inline object literal and import the function from an assistant-ui package.
- To name the two tools apart, set `name`: the entry `create_notepad` with `name: "notepad"` gives the model `create_notepad` and `update_notepad`.

## Artifacts

An artifact is a thread-scoped interactable shown twice: a small card in the message, and a panel that mounts the same instance at full size. Which artifact is open is your own state.

```tsx title="app/toolkit.tsx"
"use generative";

import { defineToolkit, unstable_interactableTool } from "@assistant-ui/react";
import { ArtifactTrigger } from "@/components/artifact";
import { artifactDescription, artifactSchema } from "@/lib/artifact";

export default defineToolkit({
  artifact: unstable_interactableTool({
    description: artifactDescription,
    stateSchema: artifactSchema,
    render: (props) => <ArtifactTrigger {...props} />,
  }),
});
```

```ts title="lib/artifact.ts"
import { z } from "zod";

export const artifactDescription =
  "An HTML document the user can open and edit. Use it for pages and visuals.";

export const artifactSchema = z.object({
  title: z.string().describe("A short title."),
  code: z.string().describe("A complete HTML document."),
});

export type Artifact = z.infer<typeof artifactSchema>;
```

```tsx title="components/artifact.tsx"
"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import {
  unstable_useInteractable as useInteractable,
  unstable_useInteractableVersions as useInteractableVersions,
  type Unstable_InteractableToolRenderProps,
} from "@assistant-ui/react";
import {
  artifactDescription,
  artifactSchema,
  type Artifact,
} from "@/lib/artifact";

const OpenArtifact = createContext<{
  openId: string | null;
  open: (id: string | null) => void;
}>({ openId: null, open: () => {} });

export function ArtifactProvider({ children }: { children: ReactNode }) {
  const [openId, open] = useState<string | null>(null);
  return (
    <OpenArtifact.Provider value={{ openId, open }}>
      {children}
    </OpenArtifact.Provider>
  );
}

export function ArtifactTrigger({
  id,
  state,
  version,
  streaming,
}: Unstable_InteractableToolRenderProps<Artifact>) {
  const { open } = useContext(OpenArtifact);
  return (
    <button type="button" disabled={streaming} onClick={() => open(id)}>
      {(version?.state ?? state).title || "Untitled"}
    </button>
  );
}

export function ArtifactPanel() {
  const { openId } = useContext(OpenArtifact);
  return openId ? <OpenPanel key={openId} id={openId} /> : null;
}

function OpenPanel({ id }: { id: string }) {
  const [state, { setState }] = useInteractable("artifact", {
    id,
    description: artifactDescription,
    stateSchema: artifactSchema,
    initialState: { title: "", code: "" },
  });
  const versions = useInteractableVersions<Artifact>(id, "artifact");

  return (
    <aside>
      <textarea
        aria-label="Source"
        value={state.code}
        onChange={(event) => setState({ ...state, code: event.target.value })}
      />
      <iframe title={state.title} srcDoc={state.code} sandbox="allow-scripts" />
      {versions.map((version, index) => (
        <button key={index} type="button" onClick={version.restore}>
          Version {index + 1}
        </button>
      ))}
    </aside>
  );
}
```

Keep the schema in a module without `"use client"`, as here, because the route reads it through the toolkit. Mount `ArtifactProvider` around the thread and `ArtifactPanel` beside it. The panel's `initialState` is only a fallback, because the state comes from the thread. Keep `sandbox` without `allow-same-origin`: with both flags, a `srcDoc` page runs as your origin. [with-artifacts](https://github.com/assistant-ui/assistant-ui/tree/main/examples/with-artifacts) is a complete app.

## Versions

The thread records every version of an instance: the creating call, each user edit that was sent, and each `update_*` call.

- In `render`, `state` is the live value shared by all messages, and `version` is this message's own `{ state, isLatest, restore }`. Show `version.state` read-only for frozen history, or `state` everywhere for live editing.
- `unstable_useInteractableVersions(id, name)` lists them oldest first, each with `state`, an `origin` of `create`, `update`, or `user-edit`, and `restore()`.
- User edits enter the history when the next message is sent. For app-scoped state the list covers only the current thread.

## Schema rules

- Use an object at the root. Another root gives the model a tool without validation.
- Do not name a top-level field `id`. The update tool uses it to address the instance.
- Keep the state plain JSON. `undefined`, `NaN`, and functions make every message look like a change.
- Give array items an `id` field. The model then sends `add`, `update`, `remove`, and `clear` operations instead of the whole array, and new items get their id from assistant-ui.
- Other fields merge shallowly: the model sends the fields it changes, and a nested object replaces the old one.
- `description` is model-facing. Say what a new item needs and what the fields mean.

## Persistence

App-scoped state lives in memory. To keep it across reloads, pass an adapter defined at module level:

```tsx title="lib/interactables-storage.ts"
import type { Unstable_InteractablePersistenceAdapter } from "@assistant-ui/react";

const KEY = "app-interactables-v1";

export const persistence: Unstable_InteractablePersistenceAdapter = {
  load: () => {
    const saved = localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : undefined;
  },
  save: (state) => localStorage.setItem(KEY, JSON.stringify(state)),
};
```

Use it as `unstable_Interactables({ persistence })`. Both methods may be async, for example to call an API.

- Saved state is keyed by instance id, so give each instance an explicit `id`.
- `save` receives the full snapshot, 500 ms after the last change. `isPending`, `error`, and `flush()` come back with `setState` for a sync indicator.
- A new adapter object means a new scope and resets state. For per-user storage, memoize the adapter on the user id.
- Loaded state is not validated. After a breaking schema change, use a new storage key or migrate in `load`.
- Thread-scoped instances never use the adapter. They return with the thread's history, without edits that were not sent yet.

## Side effects

`update_*` covers whatever lives in the state. For sending, exporting, or saving, add a normal tool. If it needs the live state, declare it with `stubTool()` in the toolkit and supply `execute` from the component with `useAuiToolOverrides`: [toolkits](../../tools/references/toolkits.md).

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| The model never calls `update_*` | The route drops the uploaded `tools`, or no component with that name is mounted |
| It overwrites the user's edits | The route does not inject snapshots |
| `Unknown id "x" for interactable "note"` | The instance unmounted, or a custom snapshot format hid the id |
| `"note" (n1) is already registered` in development | Two owners use one id. Keep one and read elsewhere with `unstable_useInteractableState` |
| State resets on reload | No adapter, or no explicit `id` |
| "The persistence adapter identity changed" | The adapter is created during render. Move it to module level |
