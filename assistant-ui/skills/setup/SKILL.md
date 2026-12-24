---
name: setup
description: "Installs assistant-ui in a new or existing app and connects it to a backend. Use to add an AI chat UI to a project, to run the `assistant-ui` CLI (`setup`, `create`, `init`, `add`, `doctor`), when `init`, `create` or `add` stops with exit code 2, or to pick and wire a runtime: AI SDK (`useChatRuntime`), LangGraph, LangChain, Google ADK, A2A, AG-UI, Eve, Flue, OpenCode, Pi, Mastra, Cloudflare Agents, Claude Managed Agents, OpenAI Agents SDK, Pydantic AI, or a custom API. Also covers TanStack Start and Vite, Electron, Tauri, VS Code extensions, LLM gateways and DevTools. For styling the installed chat use elements; for moving an old version forward use update."
license: MIT
---

# assistant-ui Setup

A working chat needs three things: the styled components copied into the project, a runtime hook that connects them to a backend, and the backend itself. This skill gets all three in place.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Choose how to install

| Situation | Do this |
| --- | --- |
| First install, in an empty folder or an existing app | `npx assistant-ui@latest setup`, in the background |
| The same, with nobody there to answer questions | `npx assistant-ui@latest setup --unattended`, in the background |
| The user named a template, example or component, or the app already has assistant-ui and needs one more component | `create` or `add` with `--force` |
| The guided setup cannot run (no network access to assistant-ui.com) or the user wants to do it by hand | [By hand](#by-hand) |

`init`, `create` and `add` stop with exit code 2 when a coding agent runs them. They run normally while a `setup` session is active in the same folder or a parent of it, and otherwise need `--force` (or `ASSISTANT_UI_ALLOW_AGENT=1`). Pass it when the user asked for that specific command or change, not to get around the guided setup.

## Guided setup

`setup` plans the install with you, installs the prestyled components, and shows the user your questions, the plan and your progress on a web page. It is the live connection to that page and runs until the install ends, often ten minutes or more, so a foreground call dies at your tool's timeout. Start it as a background task (Claude Code: Bash with `run_in_background`), or:

```bash
log=$(mktemp); echo "$log"
npx assistant-ui@latest setup > "$log" 2>&1 &
```

Then read its output. It starts with the setup's own URL and complete instructions for this install. They match the released CLI, so follow them over anything here. The shape is always the same:

1. **Leave the process running.** Later output is one JSON array of events per line. New lines do not wake you, so read them between other commands. If the process dies, reconnect with `npx assistant-ui@latest setup <url> stream`, again in the background.
2. **Run each step in another shell** as `npx assistant-ui@latest setup <url> <command>`. Write it out in full each time: zsh does not split an unquoted variable, so `$S status` fails.
3. **Plan before you change anything.** Read the project, `ask` only what it does not answer, and submit `plan --file plan.md --wait`. Install steps are refused until the user approves.
4. **Install.** Declare steps with `add-step` and report them with `step <id> active` and `step <id> done`. During this time `init`, `create` and `add` work without `--force`.
5. **Finish** with `done --summary "..." --preview http://localhost:3000` and leave the dev server running. The user closes the setup or sends a follow-up on the stream.

Do not end your turn to wait for an answer, because nothing resumes you. Block with `wait <input-id>`, `plan --wait` or `ask --wait`. Each gives up after 100 seconds with `"status":"waiting"` and a `next` command: run that, and do not ask or submit again. An `input.needed` event means the user is not on the page. Do what its message says, usually asking in your own conversation and passing the reply on with its `answer` command.

If the user enters an API key on the page, you never see it. Write it to the project with `env <input-id> OPENAI_API_KEY --file .env.local`.

With `--unattended`, decide every choice yourself, approve your own plan with `answer plan approve`, skip steps that need a person, and end your reply with what is left for the user. `--no-open` never opens a browser. `--products <slugs>` installs other items from [the catalog](https://www.assistant-ui.com/catalog.md). To stop early, run `setup <url> cancel`, then end the process.

## Direct commands

```bash
npx assistant-ui@latest create my-app -t default --force    # new project
npx assistant-ui@latest init --yes --force                  # existing Next.js app without components.json
npx assistant-ui@latest add thread thread-list --force      # components only
```

- **`create`** needs a new or empty directory. Without a terminal it does not prompt: it uses the `default` template, the directory `my-aui-app`, and also installs the agent skills (`--no-skills` skips them). Use one of `-t`, `-e`, `--native` or `--ink`. `--preset <name-or-url>` works alone or with `-t`.
- **`init`** runs `shadcn init`, adds the thread, `app/assistant.tsx` and `app/api/chat/route.ts`, and renders `<Assistant />` on the home page if that is still the create-next-app starter. Without a terminal it needs `--yes`. It does nothing when `components.json` exists, and runs `create` when there is no `package.json`.
- **`add`** copies components into `components/assistant-ui/elements/`. It does not add a runtime or a route. In a project that depends on `react-native` it installs the native versions.

Templates for `-t`: `default` (AI SDK), `minimal` (AI SDK, components kept local), `cloud`, `cloud-clerk`, `cloud-harness` (use `npx assistant-ui@latest cloud setup <dir>`, which also provisions it), `langchain`, `mcp`, `eve`, `vscode`.

`-e` starts from a complete app for one backend or feature. [Working examples by need](./references/examples.md) lists them, with more to read on GitHub.

## By hand

This path uses only the shadcn CLI, so the agent gate does not apply. If the project has no `components.json`, run `npx shadcn@latest init --defaults --yes` first. Then register the assistant-ui registry; the `{style}` part selects the Base UI or Radix version that matches the project:

```json title="components.json"
{
  "registries": {
    "@assistant-ui": "https://r.assistant-ui.com/styles/{style}/{name}.json"
  }
}
```

```bash
npx shadcn@latest add @assistant-ui/thread @assistant-ui/thread-list
npm install @assistant-ui/react @assistant-ui/ai-sdk ai @ai-sdk/openai zod
```

Finish with the route and page from [ai-sdk.md](./references/ai-sdk.md), or the runtime your backend needs. `shadcn` may tell you to wrap the layout in `TooltipProvider`; the assistant-ui components bring their own.

## Pick a runtime

Match the backend the project already has. With no agent framework, use the AI SDK.

| Backend | Hook | Package |
| --- | --- | --- |
| [Vercel AI SDK](./references/ai-sdk.md), or any route that returns its UI message stream | `useChatRuntime` | `@assistant-ui/ai-sdk` |
| [LangGraph](./references/langchain.md) through `useStream` from `@langchain/react` | `useStreamRuntime` | `@assistant-ui/react-langchain` |
| [LangGraph](./references/langgraph.md) through the LangGraph SDK, or your own event stream | `useLangGraphRuntime` | `@assistant-ui/react-langgraph` |
| [Google ADK](./references/google-adk.md), JavaScript or Python | `useAdkRuntime` | `@assistant-ui/react-google-adk` |
| [AG-UI](./references/ag-ui.md) agent server | `useAgUiRuntime` | `@assistant-ui/react-ag-ui` |
| [A2A](./references/a2a.md) agent server | `useA2ARuntime` | `@assistant-ui/react-a2a` |
| [Eve](./references/eve.md) | `useEveAgentRuntime` | `@assistant-ui/eve` |
| [Flue](./references/flue.md) | `useFlueRuntime` | `@assistant-ui/flue` |
| [OpenCode](./references/opencode.md) server | `useOpenCodeRuntime` | `@assistant-ui/react-opencode` |
| [Pi](./references/pi.md) coding agent | `usePiRuntime` | `@assistant-ui/react-pi` |
| [Mastra](./references/mastra.md) | `useChatRuntime` | `@assistant-ui/ai-sdk` |
| [Cloudflare Agents](./references/cloudflare-agents.md) | `useAISDKRuntime` | `@assistant-ui/ai-sdk` |
| [Claude Managed Agents](./references/claude-managed-agents.md) | `useExternalStoreRuntime` | `@assistant-ui/react` |
| [Pydantic AI](./references/agent-sdks.md) | `useAgUiRuntime` | `@assistant-ui/react-ag-ui` |
| [OpenAI Agents SDK](./references/agent-sdks.md), TypeScript | `useChatRuntime` | `@assistant-ui/ai-sdk` |
| [OpenAI Agents SDK](./references/agent-sdks.md), Python | `useDataStreamRuntime` | `@assistant-ui/react-data-stream` |

No framework in the list? Decide by who owns the messages and the wire format; [custom-backend](./references/custom-backend.md) has the code:

| You have | Hook |
| --- | --- |
| An API you call per turn, in any format | `useLocalRuntime` |
| Messages already in Redux, Zustand, TanStack Query or a server log | `useExternalStoreRuntime` |
| A backend that emits the data stream protocol, or a Python server that can | `useDataStreamRuntime` |
| An agent whose state should show in the UI, or that takes custom commands | `useAssistantTransportRuntime` |

Whatever you pick, the UI code is the same: create the runtime, pass it to `AssistantRuntimeProvider`, render `Thread` inside.

## Other targets

| Target | Start with |
| --- | --- |
| Expo or React Native | `create my-app --native`, then the [react-native](../react-native/SKILL.md) skill. `useChatRuntime` and most adapters above work there too, pointed at an absolute URL |
| Terminal | `create my-app --ink`, then the [ink](../ink/SKILL.md) skill |
| Vue 3 or Nuxt | The [vue](../vue/SKILL.md) skill |
| Solid 2 | The [solid](../solid/SKILL.md) skill |
| Svelte 5 or SvelteKit | The [svelte](../svelte/SKILL.md) skill |
| TanStack Start, React Router, plain Vite | [tanstack](./references/tanstack.md) |
| Electron, Tauri, VS Code extension | [desktop](./references/desktop.md) |

The CLI scaffolds React, React Native and Ink only. Other frameworks, such as Angular, have no binding: mount the React chat in an element of the page, or tell the user.

## Check an install

`assistant-ui doctor` lists duplicate and outdated assistant-ui packages and exits 1 on duplicates. `assistant-ui info` prints versions for a bug report. `assistant-ui mcp --claude-code` (or `--cursor`, `--vscode`, `--windsurf`, `--zed`, `--claude-desktop`) connects an editor to the docs server. None of these is gated. To raise versions, use the [update](../update/SKILL.md) skill.

## Gotchas

- **`init` prints "Project is already initialized" and nothing changed.** The project has a `components.json`. Add the thread as shown in [By hand](#by-hand) and write the route and page yourself.
- **`Module not found: @/components/assistant-ui/elements/thread.aui`.** The component is not installed, or `@/*` in `tsconfig.json` points elsewhere. Runtime-connected components end in `.aui`.
- **Components fail to compile against `components/ui`.** The Radix version landed in a Base UI project or the reverse. Commit, set the registry URL above, and add the components again with `--overwrite`, which replaces edited files; [elements](../elements/SKILL.md#update-a-copied-element) shows how to keep edits.
- **`create` ends with "Project created with missing components".** The project is there. Run the retry command it prints from the project folder.
- **`setup` is an unknown command.** npx used a cached version: `npx -y --prefer-online assistant-ui@latest setup`.
- **The chat ignores a tool, or stops after one runs.** This is runtime wiring, not install; see the gotchas in [ai-sdk.md](./references/ai-sdk.md).

## References

- [ai-sdk](./references/ai-sdk.md): route, page, request body, tools, approvals, history and options. Open it for most web apps.
- [custom-backend](./references/custom-backend.md): your own API, message store or protocol.
- [langgraph](./references/langgraph.md), [langchain](./references/langchain.md), [google-adk](./references/google-adk.md), [a2a](./references/a2a.md), [ag-ui](./references/ag-ui.md), [eve](./references/eve.md), [flue](./references/flue.md), [opencode](./references/opencode.md), [pi](./references/pi.md): the adapter packages, one file each.
- [mastra](./references/mastra.md), [cloudflare-agents](./references/cloudflare-agents.md), [claude-managed-agents](./references/claude-managed-agents.md), [agent-sdks](./references/agent-sdks.md): agent frameworks that use one of the runtimes above.
- [tanstack](./references/tanstack.md): any web app that is not Next.js.
- [desktop](./references/desktop.md): Electron, Tauri and VS Code.
- [providers](./references/providers.md): another model provider, a gateway, a local model, or a ChatGPT plan for development.
- [devtools](./references/devtools.md): look at runtime state and events in the browser.

## Related skills

- [elements](../elements/SKILL.md): restyle the thread and add the rest of the catalog.
- [tools](../tools/SKILL.md): define tools, tool UI and approvals once the chat runs.
- [cloud](../cloud/SKILL.md): persistence, auth and the thread list on Assistant Cloud.
- [runtime](../runtime/SKILL.md): read and drive the runtime from your own components.
