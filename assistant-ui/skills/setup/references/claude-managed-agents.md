# Claude Managed Agents

[Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview) is Anthropic's hosted agent platform. A session runs the agent loop in a sandbox on Anthropic's side, keeps the whole conversation as an event log, and streams each step as an event.

There is no assistant-ui package for it, because a session maps onto two core hooks:

- `useExternalStoreRuntime` renders messages computed from the session's event log.
- `useRemoteThreadListRuntime` shows the session list as the thread list. A thread is a session, with the same id, so the app needs no conversations table.

## Start from Anthropic's quickstart

Anthropic maintains a complete Next.js implementation under the MIT license. Its library and routes compile against 0.16 unchanged, and they handle reconnects, message echoes and approval races that a first draft misses. Copy them instead of rewriting them:

```bash
git clone --depth 1 https://github.com/anthropics/claude-quickstarts /tmp/claude-quickstarts
Q=/tmp/claude-quickstarts/managed-agents/assistant-ui
mkdir -p lib app/api
cp -R "$Q/lib/managed-agents" "$Q/lib/anthropic.ts" "$Q/lib/owned-session.ts" "$Q/lib/sse.ts" lib/
cp -R "$Q/app/api/sessions" app/api/
cp -R "$Q/agents" "$Q/environments" .
npm install @anthropic-ai/sdk assistant-stream
```

Do not copy its `components/assistant-ui` folder, which belongs to an older release. Install current components with `npx shadcn@latest add @assistant-ui/thread @assistant-ui/thread-list`, then mount the provider:

```tsx title="app/page.tsx"
import { ManagedAgentsRuntimeProvider } from "@/lib/managed-agents/runtime-provider";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

export default function Page() {
  return (
    <ManagedAgentsRuntimeProvider>
      <main className="grid h-dvh grid-cols-[260px_1fr]">
        <ThreadList />
        <Thread />
      </main>
    </ManagedAgentsRuntimeProvider>
  );
}
```

Define the agent in `agents/*.md` (model, tools, permission policies, system prompt) and its sandbox in `environments/*.yaml`. Then create both once with Anthropic's `ant` CLI:

```bash
ant auth login
ant apply agents environments
```

This writes their ids to `claude-lock.json`, which `lib/anthropic.ts` reads. On a host without that file, set `CLAUDE_AGENT_ID`, `CLAUDE_ENVIRONMENT_ID` and `ANTHROPIC_API_KEY`. If you rename the agent or environment file, change the two paths at the bottom of `lib/anthropic.ts`. Also change the value in `SESSION_METADATA` there; it marks the sessions that belong to your app.

## How events become messages

`lib/managed-agents/reducer.ts` is one pure function over the event list. Opening an old session replays `sessions.events.list()` through it, and a live session feeds the stream through it, so both show the same thing.

| Event | In the thread |
| --- | --- |
| `user.message` | User message |
| `agent.message` | Assistant text, complete and final |
| `event_start`, `event_delta` | A preview of that text while it is written |
| `agent.thinking` | A reasoning part. It signals progress; the API sends no reasoning text |
| `agent.tool_use`, `agent.mcp_tool_use`, `agent.custom_tool_use` | A tool call whose `toolCallId` is the event id |
| `agent.tool_result`, `agent.mcp_tool_result`, `user.custom_tool_result` | That tool call's result |
| `session.status_idle` with `stop_reason.type` `requires_action` | Message status `requires-action`, and `approval: { id }` on each tool call it lists |
| `user.tool_confirmation` | The approval, allowed or denied |
| `session.status_running`, `session.status_idle` | `isRunning` |
| `session.error` | An error on the message, or a retry notice |

The default `Thread` renders the approval as Allow and Deny. A tool pauses for approval when its permission policy is `always_ask`. Set `always_allow` for sessions nobody watches, or they wait forever.

## Rules to keep when you change it

- **Open the stream before sending.** It only carries events emitted after it connects. After every reconnect, read the event list again and drop duplicates by event id.
- **Treat previews as display only.** The server may stop sending deltas under load, and some organizations do not receive them. Replace the preview with `agent.message` when it arrives, and close it on `span.model_request_end` when the turn was cut off.
- **Send confirmations together.** If several calls wait, put all answers in one `events.send`. Separate requests race, and the later one is rejected.
- **`tool_use_id` is the event id** of the tool use, not a `toolu_` id. `deny_message` is only accepted with `deny`, and reaches the agent as the tool's result.
- **Answer your own custom tools.** The session waits until the client sends `user.custom_tool_result`. Check `evaluated_permission` on the event: `allow` means run it now, `ask` means it needs a `user.tool_confirmation` first, `deny` means do nothing.
- **Stop means interrupt.** Send `user.interrupt`; closing the stream leaves the agent working. Wait until the session is no longer running before you archive or delete it.
- **Archived sessions cannot be restored,** so the adapter's `unarchive` throws. Do not offer it.
- **Check ownership on every route.** The session id comes from the browser, and your API key can read every session in the workspace. `ownedSession()` checks the agent and the metadata tag. The quickstart has no sign-in, so before deploying add a user id to the session's `metadata` and check it there and in the list route.

For the hooks themselves, see [external-store](../../runtime/references/external-store.md) and [remote-adapter](../../thread-list/references/remote-adapter.md).
