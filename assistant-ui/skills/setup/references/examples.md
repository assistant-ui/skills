# Working examples by need

Complete apps from the assistant-ui repository. Read the one closest to the task before you write something from scratch.

A name in **bold** can be created with `npx assistant-ui@latest create my-app -e <name>`. Every one is at `https://github.com/assistant-ui/assistant-ui/tree/main/examples/<name>`. They follow the `main` branch, so check an API against the installed version before you copy it.

## Backends

| Need | Example |
| --- | --- |
| AI SDK | **`with-ai-sdk-v7`** |
| An API with its own request format | `recipe-own-backend` |
| Messages in a store of your own | **`with-external-store`** |
| Chat history in your own database | `recipe-chat-history` |
| Assistant Cloud | **`with-cloud`** |
| LangGraph, LangChain | **`with-langgraph`**, `with-langchain` |
| Google ADK | **`with-google-adk`** |
| AG-UI, A2A | **`with-ag-ui`**, `with-a2a` |
| Pydantic AI, with runs that survive a closed tab | `with-pydantic-ai-durable` |
| Eve, Flue | **`with-eve`**, `with-flue` |
| Coding agents | `with-opencode`, `with-pi` |
| An agent server that streams its state | **`with-assistant-transport`** |
| A reply that survives a reload | **`with-resumable-stream`** |

## Features

| Need | Example |
| --- | --- |
| A tool result as a component | `recipe-tool-ui` |
| Asking before a tool runs | `recipe-tool-approval` |
| Reasoning, tool calls and sources in groups | **`with-chain-of-thought`** |
| An artifact panel beside the chat | **`with-artifacts`** |
| A document that the user and the assistant both edit | `with-agent-document-editor` |
| Components that both can change | **`with-interactables`** |
| Filling in a form | **`with-react-hook-form`** |
| Interfaces composed by the model | `with-generative-ui`, **`with-openui`** |
| Image generation | `with-image-generation` |
| Working on files in the browser | **`with-ffmpeg`** |
| Your own thread list | **`with-custom-thread-list`** |
| Very long threads | `with-virtualized-thread` |
| Users connect MCP servers; tools offered to the browser | `with-mcp`, `with-webmcp` |
| Voice and dictation | **`with-livekit`**, **`with-elevenlabs-conversational`**, **`with-elevenlabs-scribe`** |
| A chat about the page the user reads | `with-article-assistant` |

## Platforms

| Need | Example |
| --- | --- |
| TanStack Start, React Router | **`with-tanstack`**, **`with-react-router`** |
| Vue, Nuxt | `with-vue`, `with-nuxt` |
| Solid | `with-solid` |
| Svelte, SvelteKit | `with-svelte`, `with-sveltekit` |
| Expo | **`with-expo`** |
| Terminal, and a terminal chat in the browser | **`with-react-ink`**, `with-react-ink-web` |
| Browser extension, VS Code extension | `with-browser-extension`, `with-vscode` |
| A scope or a runtime of your own | `with-store`, `with-tap-runtime` |
