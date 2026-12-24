# Published packages

Install from the `latest` tag and keep all `@assistant-ui/*` packages in step: `npx assistant-ui@latest update` moves them together. Most apps need only the first group and one adapter.

## Contents

- [Common combinations](#common-combinations)
- [Core](#core)
- [Backend adapters](#backend-adapters)
- [Platforms and build plugins](#platforms-and-build-plugins)
- [Rendering and input](#rendering-and-input)
- [Cloud, MCP, and tooling](#cloud-mcp-and-tooling)
- [Requirements](#requirements)

## Common combinations

| App | Packages |
| --- | --- |
| Next.js with the AI SDK | `@assistant-ui/react`, `@assistant-ui/ai-sdk`, `ai`, a provider such as `@ai-sdk/openai` |
| The same with `"use generative"` toolkits | Add `@assistant-ui/next`, or `@assistant-ui/vite` for Vite and TanStack Start |
| LangGraph or LangChain | `@assistant-ui/react` with `@assistant-ui/react-langchain` or `@assistant-ui/react-langgraph` |
| Your own backend | `@assistant-ui/react`, and `assistant-stream` on a TypeScript server |
| Expo | `@assistant-ui/react-native`, `@assistant-ui/ai-sdk`, `@assistant-ui/metro` |
| Terminal | `@assistant-ui/react-ink`, `@assistant-ui/react-ink-markdown` |
| Vue or Nuxt, Solid, Svelte or SvelteKit | `@assistant-ui/vue`, `@assistant-ui/solid` or `@assistant-ui/svelte`, with `@assistant-ui/ai-sdk`, `ai` and `react` |

## Core

| Package | Use it for |
| --- | --- |
| `@assistant-ui/react` | Primitives, hooks, core runtimes, providers, toolkits. Every React web app |
| `@assistant-ui/core` | The runtime shared by all platforms. Import it directly only when you write an adapter |
| `@assistant-ui/store` | `AuiConfig`, `AuiProvider`, `useAui`. Import it directly only when you write a scope |
| `@assistant-ui/tap` | The reactive resources under the store, for scope authors |
| `assistant-stream` | Streaming protocols, encoders, resumable streams on a server |
| `assistant-ui` | The CLI. Run it with `npx`, do not install it |

`@assistant-ui/core`, `store` and `tap` come with the platform package. If the app imports one directly, list it in `package.json` and update it together with the rest.

## Backend adapters

| Package | Hook |
| --- | --- |
| `@assistant-ui/ai-sdk` | `useChatRuntime`, `useAISDKRuntime` |
| `@assistant-ui/react-langgraph` | `useLangGraphRuntime` |
| `@assistant-ui/react-langchain` | `useStreamRuntime` |
| `@assistant-ui/react-google-adk` | `useAdkRuntime` |
| `@assistant-ui/react-a2a` | `useA2ARuntime` |
| `@assistant-ui/react-ag-ui` | `useAgUiRuntime` |
| `@assistant-ui/eve` | `useEveAgentRuntime` |
| `@assistant-ui/flue` | `useFlueRuntime` |
| `@assistant-ui/react-opencode` | `useOpenCodeRuntime` |
| `@assistant-ui/react-pi` | `usePiRuntime` |
| `@assistant-ui/react-data-stream` | `useDataStreamRuntime` |

Mastra, Cloudflare Agents, the OpenAI Agents SDK, Pydantic AI, and Claude Managed Agents have no package of their own. [setup](../../setup/SKILL.md) has a guide for each.

## Platforms and build plugins

| Package | Use it for |
| --- | --- |
| `@assistant-ui/react-native` | iOS and Android, Expo or bare |
| `@assistant-ui/react-ink`, `@assistant-ui/react-ink-markdown` | Terminal chat and Markdown in it |
| `@assistant-ui/vue` | Vue 3.5 and Nuxt |
| `@assistant-ui/solid` | Solid 2 |
| `@assistant-ui/svelte` | Svelte 5.29 or newer, and SvelteKit |
| `@assistant-ui/vscode` | A chat inside a VS Code extension webview |
| `@assistant-ui/next`, `@assistant-ui/vite`, `@assistant-ui/metro` | The compiler for `"use generative"` files |

## Rendering and input

| Package | Use it for |
| --- | --- |
| `@assistant-ui/react-markdown` | Markdown in messages; installed by the `markdown-text` element |
| `@assistant-ui/react-streamdown` | Markdown through Streamdown, with code, math and Mermaid plugins |
| `@assistant-ui/react-syntax-highlighter` | Prism highlighting for `react-markdown` |
| `@assistant-ui/react-lexical` | A rich composer input with chips for mentions |
| `@assistant-ui/generative-ui` | Interfaces composed by the model, plus Slack and Teams output |
| `generative-frame` | Widgets in HTML and SVG that the model writes, in a sandboxed frame |
| `safe-content-frame` | The sandboxed frame on its own, for any untrusted HTML |
| `@assistant-ui/react-hook-form` | Forms that the assistant can fill in |
| `@assistant-ui/trajectory` | Parsing and rendering transcripts of coding agents |
| `tw-shimmer`, `heat-graph` | A Tailwind shimmer utility and an activity heatmap |

Styled components are not a package. They are copied into the project as source; see [elements](../../elements/SKILL.md).

## Cloud, MCP, and tooling

| Package | Use it for |
| --- | --- |
| `assistant-cloud` | The Assistant Cloud client. React apps get it through `@assistant-ui/react` as `AssistantCloud`; add the package for server code |
| `@assistant-ui/react-mcp` | A settings screen where users connect their own MCP servers |
| `@assistant-ui/react-devtools` | A panel that shows runtime state and events in development |
| `@assistant-ui/react-o11y` | Primitives for trace and span views |
| `@assistant-ui/variants` | Comparing design options inside the running page during development |
| `@assistant-ui/mcp-docs-server` | A stdio proxy to the docs MCP server, for editors that cannot use a URL |

The docs MCP server itself needs no install: `https://www.assistant-ui.com/mcp`.

## Requirements

- React 18 or 19 on the web. `@assistant-ui/react-ink` needs React 19.
- `@assistant-ui/ai-sdk` needs `ai@^7.0.101`, which needs Node.js 22 or later.
- `@assistant-ui/generative-ui` needs Zod 4 for its component library and tools.
- One copy each of `@assistant-ui/core`, `store` and `tap`. `npx assistant-ui@latest doctor` reports duplicates.

Older majors and retired packages are covered in [update](../../update/SKILL.md).
