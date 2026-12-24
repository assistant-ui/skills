# API, MCP and CLI

Working with Assistant Cloud outside the chat UI: bots and jobs, admin pages, scripts and coding agents. Everything here uses an API key or a signed-in CLI, so it belongs on a server or in a terminal, never in browser code.

- [A bot or server](#a-bot-or-server)
- [REST conventions](#rest-conventions)
- [Read a project](#read-a-project)
- [Erase a user](#erase-a-user)
- [MCP endpoint](#mcp-endpoint)
- [CLI](#cli)
- [Limits](#limits)

## A bot or server

Use the client with an API key. `external_id` on the thread and on each message makes a repeated webhook delivery safe: the same id finds the same row.

```ts title="lib/store-turn.ts"
import { AssistantCloud, CloudRunReporter } from "assistant-cloud";

type Turn = {
  userId: string;
  conversationId: string;
  messageId: string;
  question: string;
  answer: string;
  usage: { inputTokens: number; outputTokens: number };
};

const text = (role: "user" | "assistant", value: string) => ({
  role,
  parts: [{ type: "text", text: value }],
});

export async function storeTurn(turn: Turn) {
  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId: turn.userId,
    workspaceId: turn.userId,
  });

  const { thread_id } = await cloud.threads.create({
    last_message_at: new Date(),
    external_id: turn.conversationId,
    upsert: true,
  });
  const newest = await cloud.threads.messages.list(thread_id, { limit: 1 });
  const user = await cloud.threads.messages.create(thread_id, {
    parent_id: newest.messages[0]?.id ?? null,
    external_id: `${turn.messageId}:user`,
    format: "ai-sdk/v6",
    content: text("user", turn.question),
  });
  const reply = await cloud.threads.messages.create(thread_id, {
    parent_id: user.message_id,
    external_id: `${turn.messageId}:assistant`,
    format: "ai-sdk/v6",
    content: text("assistant", turn.answer),
  });

  await new CloudRunReporter(cloud).report({
    threadId: thread_id,
    messageId: reply.message_id,
    userMessageId: user.message_id,
    status: "completed",
    modelId: "gpt-6-luna",
    provider: "openai",
    usage: turn.usage,
  });
}
```

Storing the user message counts the user as active for the month and queues the title. Users of the web app see these threads too when the ids match the ones their browser token names. Repeating a message id with another role answers 409.

To run a model configured in the dashboard instead of your own route, see [Assistants](https://www.assistant-ui.com/docs/cloud/assistants) (`useCloudRuntime`, in preview).

## REST conventions

Every client method is one route under `/v1`. Any language can call them:

```bash
curl "https://backend.assistant-api.com/v1/threads?limit=20" \
  -H "Authorization: Bearer $ASSISTANT_API_KEY" \
  -H "Aui-User-Id: user_123" \
  -H "Aui-Workspace-Id: user_123"
```

- `Aui-Workspace-Id` is required with an API key, except on the trace receiver. Without `Aui-User-Id` the request acts as `__SYSTEM__`.
- Errors are `{ "error": "…" }` with a status. Branch on the status. 400 from a schema check adds `details`.
- 402 has `error: "plan_limit_reached"` with `cap` and `period_end`. 429 has a `Retry-After` header.
- Several write routes refuse unknown fields with 400.

Paging differs by route:

| List | Pass | From |
| --- | --- | --- |
| Threads, project threads | `after` | The last thread's `id` |
| Messages | `after` | `next_cursor`, while `has_more` is true. A page can be short before the end. |
| Project scores | `after` | The last score's `id` |
| Project runs | `cursor` | `next_cursor` |

Some options exist only in REST, such as `GET /v1/threads?external_id=…`.

## Read a project

These routes read across every workspace and accept only an API key. The two thread routes are also `cloud.projects.threads.list(...)` and `cloud.projects.threads.messages.list(...)`.

| Route | Returns |
| --- | --- |
| `GET /v1/projects/runs` | Runs. Filter by `status`, `model_id`, `thread_id`, `created_by`, `environment`, `release`, `tag`, `from`, `to`. |
| `GET /v1/projects/runs/{run_id}` | One run with its spans |
| `GET /v1/projects/threads` | Threads with cost, tokens, feedback counts, topic and review |
| `GET /v1/projects/threads/{thread_id}/messages` | A transcript |
| `GET /v1/projects/scores` | Scores. Filter by `name`, `thread_id`, `run_id`, `since`. |
| `GET /v1/projects/usage/daily` | Runs, tokens and cost per UTC day, with `group_by=model` per model |
| `GET /v1/projects/usage/period` | Active users and titles this month against the plan |
| `GET /v1/projects/skills` | Skills published from Intelligence |

`Aui-Workspace-Id` is still required, but does not narrow the result. Put your own access check in front of any page that shows this data.

```ts title="app/admin/runs.ts"
export async function failedRuns(since: Date) {
  const query = new URLSearchParams({
    status: "error",
    from: since.toISOString(),
    limit: "100",
  });
  const response = await fetch(
    `https://backend.assistant-api.com/v1/projects/runs?${query}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.ASSISTANT_API_KEY}`,
        "Aui-User-Id": "admin",
        "Aui-Workspace-Id": "admin",
      },
    },
  );
  if (!response.ok) throw new Error(`Cloud answered ${response.status}`);
  const { runs } = await response.json();
  return runs;
}
```

## Erase a user

`DELETE /v1/projects/users/{user_id}` permanently removes a user's threads, scores and events, and answers `{ "threads": n, "runs": n }`. Runs stay for cost history, attributed to `usr_deleted`. There is no dashboard button and no client method. Never call it on your own initiative; confirm the user id with the person first.

## MCP endpoint

`https://backend.assistant-api.com/v1/mcp` gives a coding agent read-only access to a project's runs, usage, threads, scores, topics and skills:

```bash
claude mcp add --transport http assistant-cloud https://backend.assistant-api.com/v1/mcp \
  --header "Authorization: Bearer $ASSISTANT_API_KEY" \
  --header "Aui-Workspace-Id: mcp"
```

For clients configured with a file:

```json title="mcp.json"
{
  "mcpServers": {
    "assistant-cloud": {
      "url": "https://backend.assistant-api.com/v1/mcp",
      "headers": {
        "Authorization": "Bearer sk_aui_proj_...",
        "Aui-Workspace-Id": "mcp"
      }
    }
  }
}
```

The tools are `list_runs`, `get_run`, `usage_daily`, `usage_period`, `list_threads`, `get_thread`, `list_scores`, `list_topics` and `list_skills`. The key can read every conversation, so create a separate one with an expiry, and keep it out of a committed `mcp.json`.

## CLI

```bash
npx assistant-ui@latest cloud login
npx assistant-ui@latest cloud projects create my-app --json
npx assistant-ui@latest cloud projects show --project my-app
npx assistant-ui@latest cloud api-keys create --project my-app --name "my-app server" --json
npx assistant-ui@latest cloud projects set --project my-app \
  --allow-anonymous false \
  --allowed-origins https://app.example.com,http://localhost:3000
```

- `login` needs a person to approve it in a browser. `--no-open` prints the URL instead of opening it.
- `api-keys create` prints the key once. Write it to the server's secret store or an ignored `.env.local`, and do not repeat it in chat or logs.
- `--allowed-origins` replaces the whole list. An empty value clears it, which allows every origin.
- Pass `--org` when the account has more than one organization. Every command takes `--json`.
- Deleting a project or shortening retention only prints a dashboard link for a person to confirm.
- `cloud help` lists the commands and `cloud help projects set` explains one.

`cloud setup` creates something else: a new app for a chat that several people share, on a hosted harness, which is in preview. It does not add Cloud to an existing app.

## Limits

| What | Limit |
| --- | --- |
| Message `content` | 1,048,576 characters as JSON |
| Attachment | 25 MiB |
| Thread `metadata` | 16 keys, values up to 512 characters |
| Run `output_text`, tool arguments, tool results | 50,000 characters each |
| Run `attributes` with `metadata` | 16 KB |
| Trace export | 4 MB and 500 spans per trace |
| Active users per month | Free 200, Pro 5,000, Startup 100,000 |

Threads, messages, run reports, scores and project reads have no rate limit. The complete list is on [Limits](https://www.assistant-ui.com/docs/cloud/limits); prices are on [Plans and pricing](https://www.assistant-ui.com/docs/cloud/pricing). Route details: [REST API](https://www.assistant-ui.com/docs/cloud/api), [client reference](https://www.assistant-ui.com/docs/cloud/sdk), [MCP](https://www.assistant-ui.com/docs/cloud/api/mcp).
