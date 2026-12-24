---
name: cloud
description: "Adds Assistant Cloud to an assistant-ui app: saved threads, titles, attachments, feedback, run reports, traces and scores. Use when passing `cloud` to a runtime or `AISDKThreads`, constructing `AssistantCloud`, minting its tokens, connecting Clerk, Auth0, Supabase, Firebase, Better Auth or Auth.js, or calling its REST API, MCP endpoint or `assistant-ui cloud` CLI. Also for threads that vanish, `Authorization failed`, 402 or 403 answers, interrupted replies and runs without a model. For the sidebar UI or your own database use thread-list; for Langfuse, LangSmith or Helicone use observability."
license: MIT
---

# Assistant Cloud

Assistant Cloud is the hosted backend for assistant-ui. Pass one `AssistantCloud` client to a runtime and it stores threads and messages, names conversations, uploads attachments, saves feedback and reports every run to the dashboard at https://cloud.assistant-ui.com.

Written for the 0.16 release line. If the project has other versions installed, trust the types in its node_modules, then the docs: add .mdx to any docs URL for Markdown, or start at [llms.txt](https://www.assistant-ui.com/llms.txt).

## Pick the integration

| The app uses | Do this | Runs in the dashboard |
| --- | --- | --- |
| AI SDK (`useChatRuntime`), Mastra | `useChatRuntime({ cloud })` | Reported by the browser |
| Vue, Solid, Svelte, or another `AuiConfig` host | `threads: AISDKThreads({ cloud })` | Reported by the browser |
| `useLocalRuntime`, `useDataStreamRuntime` | pass `cloud` in the options | Reported by the browser |
| AG-UI, A2A | `useCloudThreadListRuntime({ cloud, runtimeHook })` | Reported by the browser |
| LangGraph, LangChain, Google ADK, OpenCode, Pi, Eve | pass `cloud` in the options; your backend stays the source of the transcript and Cloud keeps a copy | Only from [server traces](./references/telemetry.md#server-traces) |
| A bot, job or server without a browser | the client with an API key, see [api-and-cli](./references/api-and-cli.md) | Whatever it reports |

[custom-persistence](./references/custom-persistence.md) covers the rows below the first three. For a new project, the `cloud` (anonymous) and `cloud-clerk` templates are complete apps; [setup](../setup/SKILL.md) explains how to create one.

## Set up the AI SDK runtime

Copy the project's Frontend API URL from **Settings › General**. `@assistant-ui/react` re-exports `AssistantCloud`; React Native, Ink, Vue, Solid, Svelte and server code import it from `assistant-cloud`.

```bash title=".env.local"
NEXT_PUBLIC_ASSISTANT_BASE_URL=https://proj-xxxxxxxxxxxx.assistant-api.com
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantCloud, AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

const cloud = new AssistantCloud({
  baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
  anonymous: true,
});

export function Assistant() {
  const runtime = useChatRuntime({ cloud });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="grid h-dvh grid-cols-[240px_1fr]">
        <ThreadList />
        <Thread />
      </div>
    </AssistantRuntimeProvider>
  );
}
```

The browser cannot see the model or the token counts, so the route has to send them as message metadata. Without `messageMetadata` the runs show as *No model reported* and have no cost.

```ts title="app/api/chat/route.ts"
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();
  const model = openai("gpt-6-luna");
  const result = streamText({
    model,
    messages: await convertToModelMessages(messages),
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      messageMetadata: ({ part }) => {
        if (part.type === "finish-step")
          return { modelId: part.response.modelId, provider: model.provider };
        if (part.type === "finish")
          return { usage: part.totalUsage, finishReason: part.finishReason };
        return undefined;
      },
    }),
  });
}
```

To check it, send one message, reload, and open the thread again. The dashboard then shows one thread with a title and one run with a model.

## Decide who the user is

A user sees the threads of one workspace. The credential names both.

| Mode | Runs in | Use it when |
| --- | --- | --- |
| `{ baseUrl, anonymous: true }` | browser | Prototype or public demo. The identity lives in `localStorage` for 30 days, and only for one launch on React Native and Ink. |
| `{ baseUrl, authToken }` | browser | Production. `authToken` returns the auth provider's RS256 JWT, or a token your server minted. |
| `{ apiKey, userId, workspaceId }` | **server only** | Minting tokens, bots, project reads. The key can act as any user in any workspace. |

- Clerk, Auth0 and Firebase tokens work directly through an auth rule in **Settings › Access**, and so do Supabase tokens signed with RS256. Each user then gets a personal workspace.
- Organization workspaces, Better Auth, Auth.js and providers without an RS256 JWKS need a token endpoint on your server.
- Cloud does not protect your own `/api/chat`. Check the session there too.

[authorization](./references/authorization.md) explains the choice and the token endpoint; [auth-integrations](./references/auth-integrations.md) has the code per provider.

## Rules

- Create the client once per user. Module level is only for `anonymous: true`. With `authToken`, use `useState(() => new AssistantCloud(...))` in a component keyed by the user id, because a client keeps its token until shortly before it expires and would carry it over to the next account. A client created in the component body makes React throw `Too many re-renders`.
- Read `ASSISTANT_API_KEY` only on the server. Never give it a `NEXT_PUBLIC_`, `VITE_` or `EXPO_PUBLIC_` name.
- Let the runtime create threads and messages. Call the client yourself only for work outside the chat UI.
- Stay on one runtime per thread: `useLocalRuntime` cannot read what the AI SDK runtime stored.

## Client methods

Every method throws `CloudAPIError` (`status`, `code`, `details`) on an HTTP error. `cloud.threads.*` acts in the caller's workspace, from the browser or a server.

| Call | Notes |
| --- | --- |
| `cloud.threads.list({ is_archived, limit, after })` | Active or archived, never both. 20 by default, 100 at most. `after` is the last thread id. |
| `cloud.threads.get(threadId)` | One thread, with `external_id` and `metadata`. |
| `cloud.threads.create({ last_message_at, title, metadata, external_id, upsert })` | `last_message_at` is required. `upsert: true` reuses the thread with that `external_id`. |
| `cloud.threads.update(threadId, { title, metadata, is_archived })` | `metadata` is replaced as a whole. |
| `cloud.threads.delete(threadId)` | Deletes the messages too. Runs and scores stay. |
| `cloud.threads.claim({ refresh_token })` | Moves an anonymous visitor's threads to the signed-in caller. |
| `cloud.threads.messages.list(threadId, { format, limit, after })` | Deepest message first. Page on `has_more` with `next_cursor`. |
| `cloud.threads.messages.listPages(threadId, format)` | Async generator over every page. |
| `cloud.threads.messages.create(threadId, { parent_id, format, content, external_id })` | `parent_id: null` starts a root. A repeated `external_id` updates the same message. |
| `cloud.threads.messages.update(threadId, messageId, { content })` | Replaces the content in place. |
| `cloud.threads.messages.delete(threadId, messageIds)` | 1 to 200 ids. 404 when none matched. |
| `cloud.threads.messages.feedback(threadId, messageId, { type, comment })` | `type` is `"positive"` or `"negative"`. |
| `cloud.threads.runs.open(threadId, { parent_id })` | Run lease. Also `cloud.threads.runs.heartbeat(threadId, leaseId)` and `cloud.threads.runs.end(threadId, leaseId, { reason })`. Runtimes do this for you. |
| `cloud.projects.threads.list({ is_archived, limit, after })` | **API key only.** Every workspace in the project. |
| `cloud.projects.threads.messages.list(threadId, { format, limit, after })` | **API key only.** |
| `cloud.runs.report(report)` | Stores one run. |
| `cloud.scores.create({ name, data_type, value, run_id })` | One target: a run, a thread, or a message with its thread. |
| `cloud.events.track({ kind, thread_id })` | Batched. `kind` is one of 16 fixed names. |
| `cloud.files.generatePresignedUploadUrl({ filename })` | Also `cloud.files.generatePresignedDownloadUrl({ key })`. URLs last 15 minutes. |
| `cloud.auth.tokens.create()` | **API key only.** A five-minute browser token. |
| `cloud.auth.invalidate()` | Drops the cached credential of a client used outside a runtime. |

## Gotchas

- **Users turn out anonymous.** With `NEXT_PUBLIC_ASSISTANT_BASE_URL` set, `useChatRuntime` and `useLocalRuntime` create an anonymous client when you leave `cloud` out. Pass `cloud` explicitly once the app has sign-in.
- **Threads disappear on reload.** No client reached the runtime. Vite, React Router and TanStack Start do not expose `NEXT_PUBLIC_` variables, and `AISDKThreads()` without `cloud` always stays in memory.
- **`Authorization failed` with no request in the network tab.** `authToken` returned `null` or an empty string. Render the runtime only after the provider has loaded the session.
- **`Unable to determine the token expiry`.** `authToken` returned something that is not a JWT with an `exp`, such as an opaque Auth0 token or an HTML error page.
- **`Origin does not match project ID` (403).** An API key went to the `proj-…` host, or a browser token to `backend.assistant-api.com`. Leave `baseUrl` out with an API key.
- **402 with `plan_limit_reached`.** A new user's first message this month is over the plan's active user cap. Check `error.code` and show a message; users already active keep working.
- **A new conversation stays in the list without a title.** The first user message has no text, or titles failed. See [persistence](./references/persistence.md#titles).

## References

- [persistence](./references/persistence.md): what is stored and when, branches, stored formats, run leases and interrupted replies, titles, attachments, retention.
- [authorization](./references/authorization.md): hosts, workspaces, auth rules, the token endpoint, switching accounts, claiming anonymous threads, allowed origins, error table.
- [auth-integrations](./references/auth-integrations.md): code for Clerk, Auth0, Supabase, Firebase, Better Auth and Auth.js, with Cloud or with your own thread storage.
- [custom-persistence](./references/custom-persistence.md): the Cloud thread list around another runtime, LangGraph callbacks, runs your server holds, your own message format.
- [telemetry](./references/telemetry.md): run reports, redaction, server traces, feedback, scores, evaluators, engagement events.
- [api-and-cli](./references/api-and-cli.md): bots and servers, REST routes, project reads, erasing a user, MCP, `assistant-ui cloud` commands, limits.

## Related skills

- [setup](../setup/SKILL.md): creating a project and connecting a model backend.
- [thread-list](../thread-list/SKILL.md): the sidebar UI, and thread storage in your own database.
- [runtime](../runtime/SKILL.md): the runtimes and adapters that Cloud plugs into.
- [observability](../observability/SKILL.md): traces in Langfuse, LangSmith or Helicone.
- [update](../update/SKILL.md): moving from `@assistant-ui/cloud-ai-sdk` or older versions.
