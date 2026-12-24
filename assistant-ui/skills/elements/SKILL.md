---
name: elements
description: "Installs and customizes assistant-ui elements, the styled chat components copied into `components/assistant-ui/elements/`: Thread, ThreadList, AssistantModal, ToolFallback, ModelSelector, and over 100 props-driven ones such as approval cards, plans, diffs, tables and charts. Use to add or restyle one, fill a Thread slot through `components`, choose between a `.aui` file and its props-driven twin, fix a failing `@/components/assistant-ui/...` import or a Radix versus Base UI mismatch, or update a copied element without losing edits. Use primitives for unstyled parts and setup for a first install."
license: MIT
---

# Elements

Elements are styled React components built with Tailwind CSS v4 and shadcn/ui. Installing one copies its source into the project, so you change it by editing the file. The behavior underneath stays in npm packages.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick the right file

| Kind | File | Registry item | Data comes from |
| --- | --- | --- | --- |
| Runtime-connected | `elements/<name>.aui.tsx` | `thread`, `reasoning`, `task-card` | The nearest `AssistantRuntimeProvider` |
| Standalone | `elements/<name>.tsx` | `elements-agent-plan`, `elements-code-diff` | Props |
| Message renderer | `elements/<name>.tsx` | `markdown-text`, `image`, `file` | The message part it renders |

If the data is already in the thread, take the runtime-connected file. If you hold it in your own state, or it comes from a tool's arguments or result, take the standalone one. For a normal chat start with `thread`, which brings its message renderers, and add the rest around it.

Fifteen names exist in both kinds, usually with the same component name. `ThreadList` from `thread-list.aui` lists the runtime's threads; `ThreadList` from `thread-list` needs a `threads` prop. When props are unexpectedly required or missing, check the import path first.

## Install

For a project without assistant-ui, use [setup](../setup/SKILL.md). To add elements to a project that has it, make sure `components.json` has this entry:

```json title="components.json"
{
  "registries": {
    "@assistant-ui": "https://r.assistant-ui.com/styles/{style}/{name}.json"
  }
}
```

Then add items by name. Dependencies between elements, npm packages and the CSS they need come along:

```bash
npx shadcn@latest add @assistant-ui/thread @assistant-ui/thread-list
npx shadcn@latest add @assistant-ui/elements-agent-plan
```

`npx assistant-ui@latest add thread` does the same for a person in a terminal. When a coding agent runs `add`, `init` or `create` outside a `setup` session, the command stops with exit code 2. Pass `--force` only if the user asked for that command.

Afterwards check that the new file exists. If a file the item needs, such as `surfaces.tsx` or `button.tsx`, was edited, shadcn asks whether to overwrite it, even with `--yes`. In a shell without a terminal the command ends at that prompt with exit code 0, and the remaining files are never written. Answer no to keep the edited files and still get the new ones:

```bash
yes n | npx shadcn@latest add @assistant-ui/elements-todo-list --yes
```

## Use it

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

export function Assistant() {
  const runtime = useChatRuntime();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex h-dvh">
        <aside className="w-64 overflow-y-auto border-e p-2">
          <ThreadList />
        </aside>
        <div className="min-w-0 flex-1">
          <Thread />
        </div>
      </div>
    </AssistantRuntimeProvider>
  );
}
```

`Thread` fills its parent and scrolls inside it, so every parent needs a real height. A standalone element needs only props, for example `<AgentPlan steps={["Plan", "Build"]} activeIndex={1} />`. To show one for a tool call, return it from the tool's `render`; see [standalone elements](./references/standalone-elements.md#render-one-from-a-tool-call).

## Customize

Use the first step that is enough:

1. **Theme variables.** Colors, radius and fonts follow the shadcn variables in the global stylesheet (`--primary`, `--muted`, `--border`, `--radius`, `--font-sans`), so the chat matches the app without edits.
2. **A slot.** `Thread` takes `components` with `Welcome`, `AssistantMessage`, `Indicator`, `ToolFallback`, `ToolGroup`, `ReasoningGroup`, `TaskGroup` and `ComposerExtra`. Slots survive an update of the file.
3. **Your copy.** Edit the file for everything else, such as the action bar, the user message or the composer layout. `Thread` sets `--thread-max-width` and the `--composer-*` variables as inline styles on its root, so change them there.

```tsx title="components/chat.tsx"
"use client";

import {
  Thread,
  type ThreadComponents,
} from "@/components/assistant-ui/elements/thread.aui";

const components: ThreadComponents = {
  Welcome: () => (
    <h1 className="mb-6 px-2 text-2xl font-medium">Ask about your orders</h1>
  ),
};

export function Chat() {
  return <Thread components={components} />;
}
```

Keep `components` outside the component that renders `Thread`. For the UI of one specific tool use its toolkit `render`, not a slot.

## Update a copied element

`npx assistant-ui@latest update` upgrades packages and never touches copied files. To bring a copy up to date:

1. Commit, so that your edits are in Git.
2. See what would change. `--dry-run` lists every file, dependencies included, and `--diff <path>` compares one file with the registry's version. Neither writes anything. In a project with a `src` folder the path starts with `src/`.

```bash
npx shadcn@latest add @assistant-ui/thread --dry-run
npx shadcn@latest add @assistant-ui/thread --diff components/assistant-ui/elements/thread.aui.tsx
```

3. Apply the upstream changes to your file by hand. If your edits are smaller than the upstream changes, add with `--overwrite` instead and put your edits back from `git diff`.

`--overwrite` replaces every differing file in the item's dependency tree, not only the one you named. `add assistant-modal --overwrite` also resets an edited `thread.aui.tsx`, `thread-list.aui.tsx` and `components/ui/button.tsx`.

## Radix or Base UI

shadcn/ui exists for both libraries, and the `style` in `components.json` decides: a name that starts with `base-` means Base UI, anything else means Radix. The `{style}` in the registry URL picks the matching elements. Without that entry, `npx shadcn@latest add @assistant-ui/...` still works but always installs the Radix version.

In your edits, compose Base UI's `components/ui` parts with `render={<a href="/" />}` and Radix ones with `asChild`. Primitives from `@assistant-ui/react` accept both. After changing `style`, add the elements again with `--overwrite`.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Cannot find module '@/components/assistant-ui/thread'` | The path is wrong | Runtime-connected files are `elements/<name>.aui`, all others `elements/<name>`. If the project has files directly in `components/assistant-ui/`, they are an older copy; see [update](../update/SKILL.md) |
| `Cannot find module '@/lib/utils'` | `components.json` exists but `shadcn init` never ran. Items import `cn` and do not install it | `npx shadcn@latest add @assistant-ui/utils` |
| Type errors about `asChild` or `render` on a button, tooltip or dialog | Elements and `components/ui` have different flavors | Add the `registries` entry, then add the elements again with `--overwrite` |
| Right markup, no colors or spacing | Tailwind v4 or the shadcn theme variables are missing from the global stylesheet | Run `npx shadcn@latest init`, or copy the theme block from another shadcn app |
| Panels open without animation, streaming labels do not shimmer | The CSS part of the install is missing, for example after copying a file by hand | Add the item again. It writes `@import "tw-shimmer"`, the `data-open` variants and the collapsible keyframes |
| An error about a missing provider or scope | A `.aui` file is outside `AssistantRuntimeProvider` | Move it inside, or use the standalone twin |
| `useSidebar must be used within a SidebarProvider.` | `ThreadListSidebar` uses shadcn's sidebar | Wrap the layout in `SidebarProvider` |
| Messages lose state or flicker when the parent renders | Slot components are created during render | Move the `components` object to module scope |
| The page scrolls instead of the chat, or the composer is off screen | A parent of `Thread` has no height | Use `h-dvh` on the outer element and `min-h-0 flex-1` in flex columns |

## References

- [catalog.md](./references/catalog.md): find the item, file and export for a need. Every registry item is listed once
- [aui-elements.md](./references/aui-elements.md): runtime-connected files, all `Thread` slots, thread list, modal, tool fallback, model selector, tasks, voice
- [standalone-elements.md](./references/standalone-elements.md): rules shared by all standalone elements, and rendering one from a tool call or an approval
- [standalone-messages.md](./references/standalone-messages.md): usage of reasoning, message and error elements
- [standalone-tools.md](./references/standalone-tools.md): usage of tool call, terminal, diff and permission elements
- [standalone-knowledge.md](./references/standalone-knowledge.md): usage of search, source, citation, image and map elements
- [standalone-output.md](./references/standalone-output.md): usage of table, chart, media, diagram and report elements
- [standalone-agents.md](./references/standalone-agents.md): usage of plan, task, approval, question, trace and cost elements
- [standalone-thread.md](./references/standalone-thread.md): usage of composer, voice, chat screen, search and settings elements
- [utilities.md](./references/utilities.md): `tw-shimmer`, `heat-graph`, `safe-content-frame` and coding agent transcripts

## Related skills

- [setup](../setup/SKILL.md): first install and the runtime for your backend
- [primitives](../primitives/SKILL.md): unstyled parts, when the layout itself is different
- [tools](../tools/SKILL.md): define the tools whose UI you render
- [update](../update/SKILL.md): move an older project, copied files included, to this release
