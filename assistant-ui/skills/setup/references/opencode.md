# OpenCode

`@assistant-ui/react-opencode` is a UI for an [OpenCode](https://opencode.ai) coding agent server. Each OpenCode session is a thread. Permissions, questions, sub-agents, fork and revert are covered. Use it to build your own interface for OpenCode, not as a general chat backend. The package is experimental and its API can change in any release.

## Install and wiring

```bash
npm install @assistant-ui/react @assistant-ui/react-opencode
npm install -g opencode-ai@1
```

The adapter speaks the API of the **OpenCode 1.x** server. An OpenCode 2 server has a different API and answers these requests with an HTML page.

Start the server in the project the agent should work on:

```bash
cd ~/my-project
opencode serve --port 4096
```

```tsx title="app/assistant.tsx"
"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useOpenCodeRuntime } from "@assistant-ui/react-opencode";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

export function Assistant() {
  const runtime = useOpenCodeRuntime({
    baseUrl: "http://localhost:4096",
    onError: (error) => console.error(error),
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="grid h-dvh grid-cols-[240px_1fr]">
        <ThreadList />
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

`baseUrl` is the option name, and `http://localhost:4096` its default. The model and provider keys belong to OpenCode's own config. `defaultModel: { providerID, modelID }` and `defaultAgent` choose them for messages sent from this UI.

The server accepts browser requests from any `localhost` origin. For another origin start it with `--cors https://app.example.com`.

## Protecting the server

Whoever reaches this server can run shell commands on its machine. It has no password until you set `OPENCODE_SERVER_PASSWORD`, which turns on HTTP Basic auth with the user name `opencode`. Do not ship that password to the browser. Send the traffic through a route that checks your own session:

```ts title="app/api/opencode/[...path]/route.ts"
import { isAllowed } from "@/lib/auth";

const server = process.env.OPENCODE_URL ?? "http://localhost:4096";
const credentials = btoa(`opencode:${process.env.OPENCODE_SERVER_PASSWORD}`);

async function proxy(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  if (!(await isAllowed(req))) return new Response(null, { status: 401 });

  const path = (await params).path.map(encodeURIComponent).join("/");
  const headers = new Headers({ authorization: `Basic ${credentials}` });
  for (const name of ["accept", "content-type", "x-opencode-directory"]) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  const body = req.method === "GET" ? undefined : await req.text();
  const upstream = await fetch(`${server}/${path}${new URL(req.url).search}`, {
    method: req.method,
    headers,
    signal: req.signal,
    ...(body && { body }),
  });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}

export {
  proxy as DELETE,
  proxy as GET,
  proxy as PATCH,
  proxy as POST,
  proxy as PUT,
};
```

Then point the runtime at the route. The component also renders on the server, where `window` does not exist:

```ts title="lib/opencode-url.ts"
export const opencodeUrl =
  typeof window === "undefined"
    ? "http://localhost"
    : new URL("/api/opencode", window.location.origin).href;
```

Pass it as `baseUrl`. The live events are one long response, so the host must allow streaming responses that stay open.

For other client settings, such as headers or a `directory`, build the client yourself with `createOpencodeClient` from `@assistant-ui/react-opencode` and pass it as `client`. Create it once, outside the component. The browser names the `directory` it wants in the `x-opencode-directory` header, so if users must stay in one folder, set that header in the route instead of forwarding it.

## Permissions and questions

OpenCode runs most tools without asking. To get approvals, set them to `ask` in the project's `opencode.json`:

```json title="opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "permission": { "bash": "ask", "edit": "ask" }
}
```

A permission that belongs to a tool call shows Allow, Always allow and Deny on that call in the stock `Thread`. Always allow appears when OpenCode offers a pattern to remember, and holds until OpenCode restarts. A question from the agent shows as a questionnaire on its call. Neither needs client code.

For permissions that belong to no tool call, or for your own design, use the hook:

```tsx title="components/permission-prompt.tsx"
"use client";

import { useOpenCodePermissions } from "@assistant-ui/react-opencode";

export function PermissionPrompt() {
  const { pending, reply } = useOpenCodePermissions();
  return pending
    .filter((request) => !request.tool)
    .map((request) => (
      <div key={request.id}>
        <p>{request.title ?? request.permission}</p>
        <button onClick={() => reply(request.id, "once")}>Allow</button>
        <button onClick={() => reply(request.id, "reject")}>Deny</button>
      </div>
    ));
}
```

`useOpenCodeQuestions()` lists open questions. Answer them with `replyToQuestion` or `rejectQuestion` from `useOpenCodeRuntimeExtras()`.

## Sessions

- The thread list is the server's list of top-level sessions. New, rename, archive and delete go to the server, and OpenCode writes the titles. Archiving is final, because OpenCode cannot unarchive.
- `initialSessionId` opens a session on load. `onThreadIdChange` reports the open one, for the URL.
- A run belongs to the server. After a reload the runtime loads the session and follows the live events, so no resume code is needed. Stop aborts the run on the server.
- With `cloud`, the list lives in Assistant Cloud and each cloud thread maps to a session. `initialSessionId` is then ignored.

`useOpenCodeRuntimeExtras()` has the session actions: `fork(messageId)` returns the new session's id, `revert(messageId)` and `unrevert()` move the session back and forth, `refresh()` loads it again. `useOpenCodeSession()` returns the session, and `useOpenCodeThreadState(selector)` the full state.

Regenerate reverts the turn on the server, which also undoes its file changes, and sends the message again. After a plain `revert()` the messages stay on screen, so mark or hide them yourself. Editing a message is not supported.

## Tools and attachments

OpenCode runs its own tools (`bash`, `edit`, `read` and so on). Draw them with toolkit entries of the same names, `type: "backend"` and `render`; see [tool UI](../../tools/references/tool-ui.md). Tools registered for the browser are not sent to OpenCode. The conversation of a sub-agent is attached to its `task` call; see [multi-agent](../../tools/references/multi-agent.md).

Files need the adapter of this package, because OpenCode reads text files only as `text/plain`:

```tsx title="app/runtime.ts"
import {
  OpenCodeAttachmentAdapter,
  useOpenCodeRuntime,
} from "@assistant-ui/react-opencode";

const adapters = { attachments: new OpenCodeAttachmentAdapter() };

export const useProjectRuntime = () =>
  useOpenCodeRuntime({ baseUrl: "http://localhost:4096", adapters });
```

It accepts images, PDFs and text or source files, and rejects other binaries.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Every request returns HTML and no session loads | The server is OpenCode 2 | Run `opencode-ai@1` |
| CORS errors on a deployed app | Only `localhost` origins are allowed | `--cors`, or the proxy route |
| Tools run without asking | OpenCode's default permissions | Set `permission` to `ask` |
| `Too many re-renders` | `client` is created in the component body | Create it at module scope or in `useState` |
| `Unarchive` fails | OpenCode has no such call | Hide it for this runtime |

Docs: https://www.assistant-ui.com/docs/runtimes/opencode/overview
