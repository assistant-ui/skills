# supermemory

supermemory extracts facts from conversations, keeps a maintained profile per namespace, and serves relevant memories back on the next turn. `withSupermemory` from `@supermemory/tools/ai-sdk` wraps an AI SDK language model (v5, v6 and v7): before each call it adds the profile and, in `query` or `full` mode, memories relevant to the newest user message; after the reply it saves the conversation as one document keyed by `id`.

## Environment

```sh
SUPERMEMORY_API_KEY=sm_...
```

Create the key in the supermemory console at `https://console.supermemory.ai`. Keep it on the server.

## Install

```sh
npm install @supermemory/tools supermemory
```

`@supermemory/tools` provides `withSupermemory`. `supermemory` is the API client for the memory panel routes.

## Wrap the model in the chat route

`AssistantChatTransport` sends `id` (the thread id), `messages` and `system` in the body. Resolve the namespace from the session in a helper that the chat route and the memory routes share:

```ts title="lib/user-namespace.ts"
import { createHash } from "node:crypto";
import { auth } from "@/auth";

// Take the user from the session, never from the request body.
export async function userNamespace() {
  const session = await auth();
  if (!session?.user?.id) return undefined;
  // Hashed, so an id of any length or alphabet is a valid namespace.
  const hash = createHash("sha256").update(session.user.id).digest("base64url");
  return `user_${hash}`;
}
```

In an existing route only the model changes; keep its tools and other options.

```ts
import { openai } from "@ai-sdk/openai";
import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
} from "ai";
import type { UIMessage } from "ai";
import { withSupermemory } from "@supermemory/tools/ai-sdk";
import { userNamespace } from "@/lib/user-namespace";

export async function POST(req: Request) {
  const namespace = await userNamespace();
  if (!namespace) return new Response("Unauthorized", { status: 401 });

  const {
    id,
    messages,
    system,
  }: { id: string; messages: UIMessage[]; system?: string } = await req.json();

  const model = withSupermemory(openai("gpt-6-luna"), {
    namespace,
    id,
    mode: "full",
  });

  const result = streamText({
    abortSignal: req.signal,
    model,
    instructions: system,
    messages: await convertToModelMessages(messages),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

`auth()` here is Auth.js's session lookup, which has `id` only after its session callback; without a database adapter that id changes at every OAuth sign-in, so build it from `account.provider` and `account.providerAccountId`. With Clerk, use `const { userId } = await auth()` from `@clerk/nextjs/server`; with better-auth, read `session.user.id` from `auth.api.getSession({ headers: await headers() })`. Options:

- `mode`: `"profile"` adds the user's profile, `"query"` adds memories relevant to the newest user message, and `"full"` adds both. The example sets it explicitly.
- `addMemory`: `"always"` (default) saves the conversation; `"never"` only reads, for temporary or incognito threads.
- `includeToolCalls`: `false` by default, so large tool payloads stay out of what gets extracted.
- `skipMemoryOnError`: `true` by default, so a failed or slow retrieval runs the turn without memories and retries on the next user message. `false` fails the request instead.

## Memory panel

Back the Memory element (memory chips, standalone mode) with the user's profile. Both routes resolve the namespace from the session.

```ts
import { Supermemory } from "supermemory";
import { userNamespace } from "@/lib/user-namespace";

const client = new Supermemory();

export async function GET() {
  const namespace = await userNamespace();
  if (!namespace) return new Response(null, { status: 401 });

  const { profile } = await client.profile(namespace);
  const memories = [...profile.static, ...profile.dynamic].filter(
    (memory) => !memory.id.startsWith("aggregated_"),
  );
  return Response.json(memories);
}

export async function DELETE(req: Request) {
  const namespace = await userNamespace();
  if (!namespace) return new Response(null, { status: 401 });

  const { id }: { id?: unknown } = await req.json();
  if (typeof id !== "string" || !id) return new Response(null, { status: 400 });
  // Success can still list ids it couldn't forget, so check errors.
  const { errors } = await client.memories.forget(namespace, { ids: [id] });
  if (errors.length > 0) return Response.json({ errors }, { status: 404 });
  return new Response(null, { status: 204 });
}
```

Map each `{ id, memory }` item to a chip `{ id, text: memory, change: "existing" }` and call the `DELETE` route from `onForget`, putting the chip back if the route fails. Show an error when loading fails, not an empty list. Put `key={userId}`, from the client session, on the component that fetches the memories and holds the chips, not on `MemoryChips` itself, so an account switch remounts it and the previous user's chips, or a late response for them, never show. `profile.static` holds durable facts and `profile.dynamic` recent context.

The saved conversation's document id is the thread id, so when a thread is deleted, delete its document as well. Like `forget`, it can succeed with ids in `errors`: a document that is still processing can't be deleted yet, so retry it once it's done.

```ts
const { errors } = await client.documents.delete(namespace, {
  ids: [threadId],
});
```

## Profile buckets

Buckets are named profile sections whose descriptions guide which memories land in each. A namespace exists once something is saved to it and `setBuckets` returns 404 before that, so set them after the user's first conversation. The call updates the buckets you send and leaves the others alone, so repeating it is safe. Then read only what an assistant needs.

```ts
const namespace = "<the signed-in user's namespace>";

await client.profiles.setBuckets(namespace, {
  buckets: {
    projects: "What the user is building, its stack, and where it stands",
    goals: "What the user wants to learn or get done next",
  },
});

const { profile } = await client.profile(namespace, { buckets: ["projects"] });
```

`profile.buckets` maps each bucket name to `{ id, memory }` items, which can drive one Memory element per bucket. Every namespace also has a built-in `preferences` bucket, so there's no need to define it.

## Verify

State a durable fact in one thread ("I'm vegetarian"), wait about a minute, then ask a related question in a new thread. The answer should use the fact, and `client.list(namespace, "memories")` should return it. If it does not, confirm both requests resolved the same namespace and that `SUPERMEMORY_API_KEY` is set in the runtime handling the request.
