# Old name or error to replacement

A lookup for upgrades. Find the name or message, then follow the link when the replacement needs more than a rename. Rows apply when the installed version is older than the version in the last column.

## Error messages and symptoms

| Symptom | Cause | Fix |
| --- | --- | --- |
| `"useThread" is not exported from "@assistant-ui/react"`, or the same for another context hook | Removed in 0.15 | [Context hooks](./assistant-ui.md#015) |
| `A parent AuiProvider exists` | A nested `AuiProvider` without `extends` | `extends={aui}` to add to the parent, `extends={null}` to isolate |
| `AuiProvider: a \`config\` is required` | `value` was removed without a replacement | `config={AuiConfig({ ... })}`, built in the component body |
| `You tried to define a tool with the name X, but it already exists` | The same tool is registered twice, often an old `<Tool />` next to a toolkit entry | Keep the [toolkit](./toolkits.md) entry |
| The model never calls a tool after a move to `"use generative"` | The route does not import the toolkit | [Update the route](./toolkits.md#update-the-route) |
| The model no longer sees interactable state | The route does not inject snapshots | [Legacy interactables](./toolkits.md#legacy-interactables) |
| Type error where a runtime snapshot is passed as `ThreadState` or a sibling | The name now means the store selection | [0.16](./assistant-ui.md#016) |
| `if (aui.thread)` is always true | Scope accessors are always truthy | `aui.thread.source != null` |
| Two versions of `@assistant-ui/core` or `store` | Packages were updated one by one, or `@assistant-ui/react-ai-sdk` 1.3 is still installed | Update them together, then dedupe |
| `Cannot find module '@/components/assistant-ui/thread'` | Elements moved into a folder | [Copied elements](./assistant-ui.md#copied-elements) |
| The chat request sends an empty prompt or a promise | `convertToModelMessages` is async | `await` it, and pass `{ tools }` |
| A system message in `messages` is rejected | AI SDK 7 default | Pass it as `instructions` |
| `Error [ERR_REQUIRE_ESM]` for `ai` | AI SDK 7 ships ES modules only | Use `import`, on Node.js 22 or later |
| Tooltips or menus stop working on React 18 | A copied component drops its `ref` | [React 18](./assistant-ui.md#react-18) |

## Names in `@assistant-ui/react`

| Old | Replacement | Gone or deprecated in |
| --- | --- | --- |
| `useAssistantRuntime`, `useThreadRuntime`, `useMessageRuntime`, `useComposerRuntime` | `useAui()` and its scopes | 0.15 |
| `useThread`, `useMessage`, `useComposer`, `useThreadList`, `useThreadListItem`, `useAttachment`, `useMessagePart` | `useAuiState((s) => ...)` | 0.15 |
| `aui.thread()`, `aui.message()`, `aui.composer()` | `aui.thread`, `aui.message`, `aui.composer` | 0.15, deprecated |
| `useAui({ ... })`, `AuiProvider value` | `AuiConfig`, `config`, `extends` | 0.15, deprecated |
| `s.tools.tools` | `s.tools.toolUIs` | 0.15 |
| `"mcp-app"` in `groupPartByType` | `"standalone-tool-call"` | 0.15 |
| `threadListItem.switchedTo`, `threadListItem.switchedAway` | `threads.selectionChanged` | 0.15, deprecated |
| `useAssistantApi`, `useAssistantState`, `useAssistantEvent`, `AssistantIf` | `useAui`, `useAuiState`, `useAuiEvent`, `AuiIf` | 0.14 |
| `useLocalThreadRuntime` | `useLocalRuntime` | 0.14 |
| `unstable_useRemoteThreadListRuntime`, `unstable_RemoteThreadListAdapter` | The names without `unstable_` | 0.14 |
| `getExternalStoreMessage` | `getExternalStoreMessages` | 0.14 |
| `toAISDKTools`, `getEnabledTools` | `toToolsJSONSchema` from `assistant-stream` | 0.14 |
| `runtime.threadList`, `runtime.switchToThread` | `runtime.threads`, `runtime.threads.switchToThread` | 0.14 |
| `components` on iterator primitives | A children render function | 0.14, deprecated |
| `ThreadPrimitive.If`, `MessagePrimitive.If`, `ComposerPrimitive.If`, `ThreadPrimitive.Empty` | `AuiIf` | 0.14, deprecated |
| `ThreadPrimitive.ViewportSlack` | `topAnchorMessageClamp` on `ThreadPrimitive.Viewport` | 0.13 |
| `thread.run-start` and other kebab-case events | `thread.runStart` | 0.12 |
| `TextContentPart`, `useContentPart`, `ContentPartPrimitive` and siblings | The `MessagePart` names | 0.11 |
| `MessagePrimitive.Content` | `MessagePrimitive.Parts` | 0.11 |
| `makeAssistantTool`, `useAssistantTool`, `makeAssistantToolUI`, `useAssistantToolUI` | [A toolkit](./toolkits.md) | 0.16, deprecated |
| `Interactables()`, `useAssistantInteractable`, `useInteractableState` | [The `unstable_` versions](./toolkits.md#legacy-interactables) | 0.16, deprecated |

## Packages

| Old | Replacement |
| --- | --- |
| `@assistant-ui/react-ai-sdk` | `@assistant-ui/ai-sdk`, same exports |
| `@assistant-ui/react-generative-ui` | `@assistant-ui/generative-ui`, renderer in its `/react` subpath |
| `@assistant-ui/react-ui`, `@assistant-ui/styles` | [Elements](../../elements/SKILL.md), copied into the project |
| `@assistant-ui/react-edge` | `@assistant-ui/ai-sdk`, or `@assistant-ui/react-data-stream` for a data stream backend |
| `@assistant-ui/cloud-ai-sdk` | `useChatRuntime({ cloud })`, or the `assistant-cloud` client |

AI SDK names are in [the AI SDK table](./ai-sdk.md#what-changes-in-an-assistant-ui-route).
