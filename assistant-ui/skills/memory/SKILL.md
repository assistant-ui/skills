---
name: memory
description: "Adds long-term user memory to assistant-ui chats with supermemory: the user's profile and relevant memories injected in the AI SDK route through withSupermemory, each thread saved as one document, and a Memory element panel that lists and forgets what the assistant remembers. Use when an app should remember users across threads or sessions, personalize answers from earlier conversations, show or delete stored memories, or scope memory per user, assistant, or organization. For thread and message persistence use cloud or thread-list, for the Memory element itself use elements, and for initial route wiring use setup."
license: MIT
---

# assistant-ui Memory

**Always consult [assistant-ui.com/llms.txt](https://www.assistant-ui.com/llms.txt) for the latest API.**

The docs guide for this skill is [assistant-ui.com/docs/integrations/memory/supermemory](https://www.assistant-ui.com/docs/integrations/memory/supermemory).

For supermemory itself, consult [supermemory.ai/docs/llms.txt](https://supermemory.ai/docs/llms.txt). The pages this skill relies on:

- [Vercel AI SDK](https://supermemory.ai/docs/integrations/ai-sdk.md): `withSupermemory` setup, modes and options.
- [Namespaces](https://supermemory.ai/docs/concepts/container-tags.md): naming rules and choosing a convention.
- [User profiles](https://supermemory.ai/docs/recall/user-profiles.md): reading the profile behind the memory panel.
- [Profile buckets](https://supermemory.ai/docs/user-profiles/buckets.md): creating and reading buckets.
- [Memory operations](https://supermemory.ai/docs/recall/memory-operations.md): forgetting memories.
- [Document operations](https://supermemory.ai/docs/ingestion/document-operations.md): deleting a thread's document.

assistant-ui has no built-in memory: thread persistence stores messages, but nothing carries what the assistant learned about a user into the next thread. supermemory extracts facts from conversations, keeps a profile per user, and serves the relevant parts back on the next turn.

## References

- [./references/supermemory.md](./references/supermemory.md) -- Install, the `withSupermemory` route, the memory panel routes, namespaces, profile buckets, and verification.

## Implementation order

1. Get a working AI SDK route first (see setup). Memory wraps the model in that route; the client needs no changes.
2. Add `SUPERMEMORY_API_KEY` to the server environment and install `@supermemory/tools` and `supermemory`.
3. Wrap the model with `withSupermemory`, using a namespace derived from the signed-in user and the `id` the transport sends as the thread id.
4. Verify across two threads: state a fact in one, ask about it in a new one.
5. Add the memory panel ([Memory element](https://www.assistant-ui.com/elements/memory-chips) in standalone mode plus two routes) when users should see and forget what is stored.

## Route handler boundary

Keep the key and every supermemory call on the server. `AssistantChatTransport` sends the thread id as `id` in the request body next to `messages` and `system`; read all three from `req.json()`, pass `system` to `streamText` as `instructions`, and await `convertToModelMessages(messages)`.

Derive the namespace from your auth session, never from the request body. A namespace is one isolated memory, and a client-chosen one lets any caller read another user's memories.

## Choose the namespace

- One per user, `user_${hash}` with a hash of the user id, is the default: every thread the user opens shares one memory.
- One per user and assistant, `user_${hash}:support`, when assistants in one app must not share what they learn.
- One per organization member, `org_${orgId}:user_${hash}`, for multi-tenant apps.

Namespaces allow letters, digits, `_`, `:` and `-`, up to 100 characters. Build them from stable ids, not emails, and hash ids that may contain anything else, such as Auth0's `auth0|123`.

## Common Gotchas

**A new thread does not know what the user said earlier**

- The conversation is saved after the reply finishes streaming, and memories form in the background, usually within about a minute. Test with a pause between the two threads.
- Check that both requests resolve to the same namespace.
- On a serverless host the last save can be cut off: as of `@supermemory/tools` 3.3.2 the response doesn't wait for it. The next message in that thread saves the whole conversation again.

**Memories leak between users**

- The namespace comes from the request body or a module-level constant. Resolve it from the session inside the handler.
- The memory panel keeps the previous user's chips after an account switch. Put `key={userId}` on the component that fetches the memories and holds the chips, not on `MemoryChips`, so it remounts, and add the organization id if the namespace has one.
- The open chat stays after an account switch without a page load, and the next message saves it into the new user's memory. Key the component that calls `useChatRuntime` the same way.

**Every request returns 401 with Auth.js**

- Auth.js v5 leaves `id` off `session.user` by default. Add the session callback from the Auth.js integration page so the namespace has a stable user id.

**Memory is empty after signing in again with Auth.js**

- Without a database adapter, Auth.js makes a new `user.id` at every OAuth sign-in. In the `jwt` callback, set `token.id` to `${account.provider}:${account.providerAccountId}` when `account` is present.

**`withSupermemory` throws that `id` is required**

- A custom `prepareSendMessagesRequest` returned its own `body` and left out `id`. Keep `id` in that body; `AssistantChatTransport` sends it by default.

**A memory cannot be forgotten**

- Profile items whose id starts with `aggregated_` are summaries of several memories. List only the other items in a forget UI.
- Forgetting removes a memory from recall; the thread it came from stays stored as a document. Delete the document with the thread.

**The wrapped model is created once at module scope**

- Create it inside the handler, from that request's namespace and thread id.

**`setBuckets` returns 404**

- A namespace does not exist until something is saved to it. Set buckets after the user's first conversation, not at sign-up.

## Related Skills

- [setup](../setup/SKILL.md) -- The AI SDK route this integration wraps.
- [elements](../elements/SKILL.md) -- The Memory element (memory chips) used by the memory panel.
- [thread-list](../thread-list/SKILL.md) -- Stable thread ids and the delete hook for removing a thread's document.
- [cloud](../cloud/SKILL.md) -- Assistant Cloud persistence, which stores threads; memory stores what is learned about the user.
