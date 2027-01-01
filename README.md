# assistant-ui skills

Agent skills that teach Claude Code, Codex, Cursor, and other coding agents to build AI chat interfaces with [assistant-ui](https://www.assistant-ui.com). They are written for the 0.16 release line.

## Install

```bash
npx skills add assistant-ui/skills
```

Add a single skill with `--skill`:

```bash
npx skills add assistant-ui/skills --skill tools
```

In Antigravity, install them as a plugin:

```bash
agy plugin install https://github.com/assistant-ui/skills/tree/main/assistant-ui
```

`npx assistant-ui@latest create` offers to install them with a new project, and `npx assistant-ui@latest agent "add a chat sidebar"` starts Claude Code with them loaded.

## Skills

Agents load the right skill from its description. In Claude Code you can also call one by name, for example `/setup`.

| Skill | What it covers |
| --- | --- |
| `/assistant-ui` | Overview: how the parts fit together, choosing a runtime and packages, and which skill to use |
| `/setup` | Installing with the CLI and connecting a backend: AI SDK, LangGraph, LangChain, Google ADK, A2A, AG-UI, Eve, Flue, OpenCode, Pi, Mastra, Python agents, or your own |
| `/elements` | The styled components: installing, customizing, and the full catalog |
| `/primitives` | Unstyled parts for a custom thread, composer, message, or action bar |
| `/markdown` | Markdown, syntax highlighting, math, and diagrams in messages |
| `/runtime` | Chat state, actions and events, custom runtimes, attachments, speech, and voice |
| `/thread-list` | Several conversations: sidebar, switching, and your own storage |
| `/tools` | Tools the model can call, tool UI, approvals, MCP, MCP Apps, and WebMCP |
| `/react-mcp` | A settings screen where users connect their own MCP servers |
| `/generative-ui` | Interfaces the model composes, including Slack, Teams, A2UI, and sandboxed frames |
| `/copilots` | An assistant that reads and edits the app around it |
| `/streaming` | Streaming protocols, custom backends, resumable streams, and Python |
| `/cloud` | Assistant Cloud: saved threads, authorization, run reports, and scores |
| `/observability` | Tracing with Langfuse, LangSmith, or Helicone, and trace views |
| `/memory` | Remembering users across threads with supermemory, and a panel to see and forget it |
| `/vue` | Vue and Nuxt |
| `/solid` | Solid |
| `/svelte` | Svelte and SvelteKit |
| `/react-native` | Expo and React Native |
| `/ink` | Chat in the terminal |
| `/update` | Upgrading assistant-ui and the AI SDK |

## Maintain

Each skill is a `SKILL.md` with details in `references/`. The skills describe the current release only. Anything about older versions belongs in `update`.

Before you open a pull request, check the skills against an assistant-ui checkout of the release they describe. Run `pnpm install` and `pnpm build` in the checkout first.

```bash
node scripts/check-skills.mjs --assistant-ui ../assistant-ui
```

The script checks frontmatter, links, and docs URLs, compiles every `ts`, `tsx`, `vue`, and `svelte` block against the built packages, parses the JSON, shell, and Python blocks, and rejects retired APIs. Useful flags:

- `--skill <name>` checks one skill.
- `--fix` formats the code blocks.
- `--verbose` lists names that a block leaves undefined and packages the checkout does not install.
- `--extra-modules <node_modules>` adds third-party packages to compile against.

A block that shows old code on purpose starts with `// Before` and is skipped.

The [assistant-ui](https://github.com/assistant-ui/assistant-ui) repository pins a commit of this one for the docs site and for `assistant-ui agent`. Move that pin after a change here lands.

## ChatGPT and Codex

The same `assistant-ui/` plugin directory carries a Codex manifest (`assistant-ui/.codex-plugin/plugin.json`), so ChatGPT and Codex read the skills that Claude Code reads. The plugin is skills only: it declares no MCP server, because ChatGPT limits any plugin that does to the desktop app.

A workspace admin can import it from GitHub under **Admin > Plugins > Add > Import marketplace** with this repository as the Source and an empty Path. The marketplace file is `.agents/plugins/marketplace.json`.

To submit it to the ChatGPT plugin directory, zip the plugin directory's contents and upload the file at [platform.openai.com/plugins](https://platform.openai.com/plugins):

```bash
cd assistant-ui && zip -r ../assistant-ui-plugin.zip . -x '*.DS_Store'
```

Publishing needs an organization owner, or a member with Apps Management Write, on a verified developer identity. A change to the manifest or a skill needs a new ZIP and a new review.

## Links

- [Documentation](https://www.assistant-ui.com/docs)
- [assistant-ui on GitHub](https://github.com/assistant-ui/assistant-ui)
- [Discord](https://discord.gg/S9dwgCNEFs)

## License

MIT
