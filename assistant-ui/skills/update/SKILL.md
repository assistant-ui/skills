---
name: update
description: "Upgrades an existing app to assistant-ui 0.16 and AI SDK 7. Use when bumping or migrating @assistant-ui/* packages, assistant-stream, assistant-cloud, or ai; when types or the build break after an upgrade; or when code still uses useThread, useAssistantRuntime, aui.thread(), makeAssistantTool, @assistant-ui/react-ai-sdk, ThreadPrimitive.If, a components prop on primitives, Interactables(), or ThreadState for a runtime snapshot. Covers the update, upgrade, codemod, and doctor commands, version pins for older AI SDK majors, duplicate Core copies, and rollback. For a first install use setup."
license: MIT
---

# Upgrade assistant-ui

Everything about older versions lives in this skill. The other skills describe only the current API, so finish the upgrade here before you follow them.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## The order that works

1. **Start from a clean, committed tree,** so the codemods produce a readable diff and the lockfile can be restored.
2. **Find the starting point.** Read the installed versions, not the ranges in `package.json`.
3. **AI SDK first.** If `ai` is below 7, migrate it before anything else. The v6 adapter pulls in Core and Store 0.2, and web 0.15 and later use 0.3, so a mixed install has two runtimes that do not share context.
4. **Packages.** Update every assistant-ui package together.
5. **Codemods, then hand edits,** oldest version first.
6. **Check for duplicates,** then typecheck, build, and exercise the chat.

```bash
npx assistant-ui@latest info            # installed versions, framework, package manager
npx assistant-ui@latest doctor          # duplicate or outdated packages, exits 1 on duplicates
npx assistant-ui@latest update --dry    # prints the install command
npx assistant-ui@latest update
npx assistant-ui@latest upgrade --dry --print   # previews every codemod
npx assistant-ui@latest upgrade
```

`update` changes versions and never touches source. `upgrade` runs codemods and leaves versions alone, apart from offering to install an AI SDK adapter that the code imports but the project lacks. You usually need both, in that order.

## Choose what to read

| Installed | Do this |
| --- | --- |
| `ai` 4, 5 or 6 | [AI SDK](./references/ai-sdk.md), first |
| `@assistant-ui/react` below 0.15 | [assistant-ui](./references/assistant-ui.md), every section after the installed version |
| `@assistant-ui/react` 0.15 | [assistant-ui](./references/assistant-ui.md), sections 0.16 and "Deprecated in 0.16" |
| `makeAssistantTool`, `useAssistantTool`, `makeAssistantToolUI`, `useAssistantToolUI`, or `Interactables()` in the code | [Toolkits](./references/toolkits.md) |
| An error message or a removed name, and nothing else | [Lookup table](./references/breaking-changes.md) |
| `assistant-cloud` 0.1 or `@assistant-ui/cloud-ai-sdk` | "Assistant Cloud" in [assistant-ui](./references/assistant-ui.md) |

## Update the packages

Run `update` in the folder that holds the `package.json`, once per workspace package that lists assistant-ui. It installs `@latest` for every `@assistant-ui/*` package, `assistant-stream`, and `assistant-cloud` found in `dependencies` and `devDependencies`.

It does not cover:

- `generative-frame`. If the project uses it, install 0.0.17, which `@assistant-ui/generative-ui` 0.0.20 accepts as its peer.
- `ai` and `@ai-sdk/*`. `@assistant-ui/ai-sdk` needs `ai@^7.0.101`.
- Element sources in `components/assistant-ui/`. Those are the project's own files. See [Copied elements](./references/assistant-ui.md#copied-elements).
- Peer dependencies of adapters, such as `@langchain/react`.

`@latest` means the newest release line, which can be past 0.16 by the time you read this. To stay on 0.16, install `@assistant-ui/react@^0.16.0` and pick each extension by its peer range.

Versions that belong together on this line:

| Package | Version |
| --- | --- |
| `@assistant-ui/react` | 0.16.0 |
| `@assistant-ui/ai-sdk` | 0.0.26 |
| `@assistant-ui/react-ai-sdk` (re-exports the one above) | 1.5.1 |
| `@assistant-ui/core`, `store`, `tap` | 0.3.47, 0.3.26, 0.9.29 |
| `assistant-stream`, `assistant-cloud` | 0.3.65, 0.3.4 |
| `@assistant-ui/react-pi` | 0.0.41 or later for web 0.16 |
| `@assistant-ui/vue`, `solid`, `svelte` | 0.0.9, 0.0.1, 0.0.1 |
| `@assistant-ui/react-streamdown` with `@assistant-ui/react-markdown` | 0.3.28 with 0.14.31 |

## Run the codemods

`upgrade` runs these in order over every `.js`, `.jsx`, `.ts` and `.tsx` file under the current folder that contains the text `assistant-ui`:

| Codemod | What it rewrites |
| --- | --- |
| `v0-9/edge-package-split` | AI SDK exports that moved out of `@assistant-ui/react` and `@assistant-ui/react-edge` |
| `v0-11/content-part-to-message-part` | `ContentPart` names to `MessagePart`, `MessagePrimitive.Content` to `Parts` |
| `v0-12/assistant-api-to-aui` | `useAssistantApi`, `useAssistantState`, `useAssistantEvent`, `AssistantIf` |
| `v0-12/event-names-to-camelcase` | `thread.run-start` to `thread.runStart` and the rest |
| `v0-12/primitive-if-to-aui-if` | `ThreadPrimitive.If`, `MessagePrimitive.If` and similar to `AuiIf` |
| `v0-15/aui-accessor-calls-to-properties` | `aui.thread()` to `aui.thread` |

Run one on its own with `npx assistant-ui@latest codemod v0-15/aui-accessor-calls-to-properties ./src`.

The codemods follow direct imports from assistant-ui packages. They miss names that reach a file through a local re-export, a client that arrives through props (`props.aui`), and files that never mention `assistant-ui`. Search for the old names afterwards.

No codemod covers 0.16. Its change depends on where a value comes from, which a rename cannot see.

## Verify

```bash
npm ls @assistant-ui/core @assistant-ui/store @assistant-ui/tap   # pnpm: pnpm why <name>
npx assistant-ui@latest doctor
npx tsc --noEmit
```

Each of the three packages must resolve to one version. Then run the app and check, in this order: a plain message streams; a tool call renders and its result reaches the model; an approval can be answered; stop works; switching threads loads the right history; a reload keeps it.

## Gotchas

**`useAuiState` or a primitive fails inside `AssistantRuntimeProvider` after the update.** The provider and the hook come from two copies of Core or Store. Update all assistant-ui packages in one go, then run `npm dedupe` or `pnpm dedupe` and review the lockfile. A leftover `@assistant-ui/react-ai-sdk` 1.3.x is the usual cause.

**`pnpm up --latest` or `update` stays on the previous version right after a release.** pnpm's `minimumReleaseAge` holds back versions published within its window. Wait, or install the exact version with `--config.minimumReleaseAge=0`.

**The typecheck passes, but a value is wrong at runtime.** In 0.16 some runtime snapshots are assignable to the store types that now own the short names. Trace the value to its source as described in [assistant-ui](./references/assistant-ui.md#016).

**`Cannot find module '@/components/assistant-ui/thread'`.** Elements live in `components/assistant-ui/elements/`. See [Copied elements](./references/assistant-ui.md#copied-elements).

**Something broke and the cause is unclear.** Restore the previous `package.json` and lockfile together, reinstall with the frozen command (`npm ci`, `pnpm install --frozen-lockfile`), and upgrade one step at a time.

## References

- [assistant-ui](./references/assistant-ui.md): each release from 0.11 to 0.16, what is deprecated in 0.16, copied elements, LangGraph, Assistant Cloud, React 18.
- [toolkits](./references/toolkits.md): moving component and hook tool registrations to a toolkit, and legacy interactables to the current ones.
- [ai-sdk](./references/ai-sdk.md): AI SDK 4, 5 and 6 to 7, and how to stay on an older major.
- [breaking-changes](./references/breaking-changes.md): old name or error message to replacement.

## Related skills

- [setup](../setup/SKILL.md): the current AI SDK route and every other runtime.
- [tools](../tools/SKILL.md): writing toolkits once the old registrations are gone.
- [elements](../elements/SKILL.md): installing and customizing the styled components.
