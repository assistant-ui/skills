# Pi

`@assistant-ui/react-pi` is a UI for the [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) coding agent. Pi runs inside your Node.js server; the browser talks to it through routes you mount. Use it to build your own interface for Pi, for example a local tool or an internal app that runs as one long-lived process. It does not work on serverless or edge hosts, because a run lives in the server process.

The package is young and its API can change between releases. There is no docs page for it; the package README and its types are the reference.

## Install

```bash
npm install @assistant-ui/react @assistant-ui/react-pi @earendil-works/pi-coding-agent
```

Pi needs a model and a key. A machine where someone has signed in with the `pi` command and picked a default model needs nothing else. Pi reads its settings from `~/.pi/agent`, or from the folder in `PI_CODING_AGENT_DIR`.

## The server

```ts title="lib/pi.ts"
import { createPiNodeClient } from "@assistant-ui/react-pi/node";

export const pi = createPiNodeClient({
  // The agent reads, writes and runs commands in this folder.
  workspacePath: process.env.PI_WORKSPACE_PATH ?? process.cwd(),
});
```

`createPiNodeClient` keeps one supervisor for the whole process, so it survives dev reloads. Its options are fixed by the first call: restart the server after a change.

One route file serves everything the browser client calls:

```ts title="app/api/pi/[...path]/route.ts"
import { isAllowed } from "@/lib/auth";
import { pi } from "@/lib/pi";

export const runtime = "nodejs";

type Context = { params: Promise<{ path: string[] }> };

function events(req: Request, threadId: string, includeSnapshot: boolean) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      send(": connected\n\n");
      const ping = setInterval(() => send(": ping\n\n"), 20_000);
      const unsubscribe = pi.subscribe(
        threadId,
        (event) => send(`data: ${JSON.stringify(event)}\n\n`),
        { includeSnapshot },
      );
      req.signal.addEventListener("abort", () => {
        // Leaving the page must not stop the run.
        clearInterval(ping);
        unsubscribe();
        controller.close();
      });
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
    },
  });
}

async function handle(req: Request, { params }: Context): Promise<Response> {
  const [collection, id, action] = (await params).path;
  const query = new URL(req.url).searchParams;
  const body =
    req.method === "POST" || req.method === "PATCH"
      ? await req.json().catch(() => ({}))
      : {};

  if (collection === "models") {
    const threadId = query.get("threadId");
    return Response.json(
      await pi.getAvailableModels(threadId ? { threadId } : undefined),
    );
  }
  if (collection !== "threads") return new Response(null, { status: 404 });

  if (!id) {
    // The client may ask for another folder. This route always uses its own.
    if (req.method === "POST") return Response.json(await pi.createThread());
    const includeArchived = query.get("includeArchived") === "true";
    return Response.json(await pi.listThreads({ includeArchived }));
  }

  switch (action ?? req.method) {
    case "GET":
      return Response.json(await pi.getThread(id));
    case "PATCH":
      await pi.renameThread(id, body.title);
      break;
    case "DELETE":
      await pi.deleteThread(id);
      break;
    case "events":
      return events(req, id, query.get("snapshot") !== "false");
    case "messages":
      await pi.sendMessage(id, body.input);
      break;
    case "cancel":
      await pi.cancelRun(id);
      break;
    case "queue":
      return Response.json(await pi.clearQueue(id));
    case "model":
      await pi.setModel(id, body);
      break;
    case "thinking":
      await pi.setThinkingLevel(id, body.level);
      break;
    case "archive":
      await pi.archiveThread(id);
      break;
    case "unarchive":
      await pi.unarchiveThread(id);
      break;
    case "host-ui":
      await pi.respondToHostUiRequest(id, body.response);
      break;
    default:
      return new Response(null, { status: 404 });
  }
  return new Response(null, { status: 204 });
}

async function route(req: Request, context: Context) {
  // A page on another site must not reach an agent that can run commands.
  const sameOrigin = req.headers.get("sec-fetch-site") === "same-origin";
  if (!sameOrigin || !(await isAllowed(req)))
    return new Response(null, { status: 403 });
  try {
    return await handle(req, context);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(message, { status: 500 });
  }
}

export { route as DELETE, route as GET, route as PATCH, route as POST };
```

`isAllowed` is your session check. Anyone who passes it can run shell commands as the server's user, so this is not for public apps. For a tool used on one machine, start Next.js with `next dev -H 127.0.0.1`.

Keep the Pi SDK out of the server bundle:

```ts title="next.config.ts"
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@earendil-works/pi-coding-agent"],
};

export default nextConfig;
```

## The client

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  SimpleImageAttachmentAdapter,
} from "@assistant-ui/react";
import { createPiHttpClient, usePiRuntime } from "@assistant-ui/react-pi";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

const client = createPiHttpClient();
const adapters = { attachments: new SimpleImageAttachmentAdapter() };

export function Assistant() {
  const runtime = usePiRuntime({
    client,
    adapters,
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

`createPiHttpClient` calls `/api/pi`; pass `baseUrl` for another path and `headers` for a token. Import `@assistant-ui/react-pi/node` only on the server. In a desktop app you can pass any object that implements `PiClient`, for example over IPC.

Show why nothing can be sent when Pi has no usable model:

```tsx title="components/pi-status.tsx"
"use client";

import { usePiRuntimeExtras } from "@assistant-ui/react-pi";

export function PiStatus() {
  const { readiness, lastError } = usePiRuntimeExtras();
  if (readiness && readiness.state !== "ready")
    return <p role="alert">{readiness.message}</p>;
  return lastError ? <p role="alert">{lastError}</p> : null;
}
```

## Approvals

**Pi asks for nothing by default.** It runs every command the model chooses. The only pause is an extension that calls `ctx.ui.confirm`, `select`, `input` or `editor`. This one gates `bash`:

```ts title="lib/pi.ts"
import { createPiNodeClient } from "@assistant-ui/react-pi/node";
import {
  DefaultResourceLoader,
  getAgentDir,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

const askBeforeBash = (api: ExtensionAPI) => {
  api.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return;
    const allowed = await ctx.ui.confirm(
      "Run this command?",
      String(event.input.command),
    );
    if (!allowed) return { block: true, reason: "The user declined." };
  });
};

export const pi = createPiNodeClient({
  workspacePath: process.env.PI_WORKSPACE_PATH ?? process.cwd(),
  configureSession: async ({ cwd }) => {
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir: getAgentDir(),
      extensionFactories: [askBeforeBash],
    });
    await resourceLoader.reload();
    return { resourceLoader };
  },
});
```

When exactly one tool is executing, the request shows on that call as a tool approval, and the stock `Thread` draws it: Allow and Deny for `confirm`, options for `select`, a text field for `input` and `editor`. When several tools run at once, Pi does not say which one asked, so the request goes to a side channel. Render that too, or the run waits forever:

```tsx title="components/pi-requests.tsx"
"use client";

import { usePiHostUiRequests } from "@assistant-ui/react-pi";

export function PiRequests() {
  const { requests, respond } = usePiHostUiRequests();
  return requests.map((request) => {
    const requestId = request.id;
    if (request.kind === "confirm")
      return (
        <div key={requestId}>
          <p>{request.title}</p>
          <p>{request.message}</p>
          <button onClick={() => respond({ requestId, confirmed: true })}>
            Allow
          </button>
          <button onClick={() => respond({ requestId, confirmed: false })}>
            Deny
          </button>
        </div>
      );
    if (request.kind === "select")
      return (
        <div key={requestId}>
          <p>{request.title}</p>
          {request.options.map((value) => (
            <button key={value} onClick={() => respond({ requestId, value })}>
              {value}
            </button>
          ))}
        </div>
      );
    return (
      <button
        key={requestId}
        onClick={() => respond({ requestId, dismissed: true })}
      >
        {`Dismiss: ${request.title}`}
      </button>
    );
  });
}
```

Requests are kept on the server, so they are still there after a reload.

## Threads, model and queue

- The thread list comes from Pi's session files for the workspace. History, rename, delete and reopening work without further code. Pi writes no titles; the archive flag lasts until the server restarts.
- `threadId` and `onThreadIdChange` tie the open thread to the URL. `cloud` moves the list to Assistant Cloud and keeps the messages in Pi.
- A closed tab does not stop a run. After a reload the runtime shows the thread and follows a run that is still going. Stop calls Pi's cancel and also clears queued messages.
- `usePiRuntimeExtras()` has `setModel({ provider, modelId })`, `setThinkingLevel(level)` and `contextUsage`. `client.getAvailableModels()` lists the models.
- The composer stays open during a run. A message sent then steers the run. To queue it until the run ends, send it with `aui.composer.send({ steer: false })`. Render waiting messages with `ComposerPrimitive.Queue`. Pi can only clear the whole queue, with `clearQueue()` from the extras.
- Attachments are images only.
- Pi runs its own tools. Draw them with toolkit entries of the same names, `type: "backend"` and `render`; see [tool UI](../../tools/references/tool-ui.md). Tools registered for the browser are not sent to Pi.
- Edit and Regenerate are not available.

## Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Commands run without asking | Pi has no permission system | Add an extension as above |
| The run hangs on a tool | A request sits in the side channel | Render `usePiHostUiRequests()` |
| Sending fails at once | No model or no credentials | Show `readiness.message` |
| `Too many re-renders` | `createPiHttpClient()` is called in the component body | Create it at module scope or in `useMemo` |
| A changed option in `lib/pi.ts` has no effect | The supervisor keeps the options of the first call | Restart the server |
| The build fails inside the Pi SDK | Next.js bundled it | Add it to `serverExternalPackages` |
