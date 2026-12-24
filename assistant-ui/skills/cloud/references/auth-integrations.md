# Auth integrations

Code for each auth provider. The first part connects a provider to Assistant Cloud. The last part is for apps that keep threads in their own database and only need the provider to protect their routes.

- [Pick the path](#pick-the-path)
- [Shared component](#shared-component)
- [Clerk](#clerk)
- [Auth0](#auth0)
- [Supabase](#supabase)
- [Firebase](#firebase)
- [Better Auth](#better-auth)
- [Auth.js](#authjs)
- [Protect the chat route](#protect-the-chat-route)
- [Without Cloud](#without-cloud)

## Pick the path

| Provider | Private chats | Organization workspaces |
| --- | --- | --- |
| Clerk | Auth rule with a JWT template | Token endpoint |
| Auth0 | Auth rule with an API audience | Token endpoint |
| Supabase | Token endpoint, or an auth rule if the project signs with RS256 | Token endpoint |
| Firebase | Auth rule | Token endpoint |
| Better Auth, Auth.js, own sessions | Token endpoint | Token endpoint |

An auth rule needs no server code. [authorization](./authorization.md) explains rules, workspaces and why the rule path cannot serve organizations.

## Shared component

Every recipe below renders this component once the provider knows who is signed in. The `key` in each recipe mounts a new client and runtime for each user.

```tsx title="components/cloud-chat.tsx"
"use client";

import { useState } from "react";
import { AssistantCloud, AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui";

export function CloudChat({
  getToken,
}: {
  getToken: () => Promise<string | null>;
}) {
  const [cloud] = useState(
    () =>
      new AssistantCloud({
        baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
        authToken: getToken,
      }),
  );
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

The client keeps the first `getToken` it receives, so an inline arrow function is fine here.

## Clerk

1. In Clerk, create a JWT template named `assistant-ui` with the claims `{ "aud": "assistant-ui" }`.
2. In Cloud, add an auth rule with the template's issuer and JWKS endpoint, and the audience `assistant-ui`.

```tsx title="app/chat/page.tsx"
"use client";

import { useAuth } from "@clerk/nextjs";
import { CloudChat } from "@/components/cloud-chat";

export default function ChatPage() {
  const { userId, getToken } = useAuth();
  if (!userId) return null;

  return (
    <CloudChat
      key={userId}
      getToken={() => getToken({ template: "assistant-ui" })}
    />
  );
}
```

`userId` is `undefined` while Clerk loads and `null` when signed out, so the check covers both. The rule path ignores Clerk organizations: a user sees the same threads in all of them. For a list per organization, mint the token on the server and key the component with the organization too:

```ts title="app/api/assistant-ui-token/route.ts"
import { AssistantCloud } from "assistant-cloud";
import { auth } from "@clerk/nextjs/server";

export async function POST() {
  const { userId, orgId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId,
    workspaceId: orgId ? `${orgId}_${userId}` : userId,
  });
  const { token } = await cloud.auth.tokens.create();
  return new Response(token);
}
```

Then pass `` key={`${orgId ?? ""}:${userId}`} `` and `getToken={getCloudToken}`, with `getCloudToken` from [authorization](./authorization.md#token-endpoint).

## Auth0

Add an auth rule with your Auth0 issuer (it ends in `/`), the JWKS endpoint `https://<tenant>/.well-known/jwks.json`, and your API identifier as the audience. Set the same identifier as `authorizationParams.audience` on `Auth0Provider`. Without an audience Auth0 returns an opaque token, and the client fails with `Unable to determine the token expiry`.

```tsx title="app/chat/page.tsx"
"use client";

import { useAuth0 } from "@auth0/auth0-react";
import { CloudChat } from "@/components/cloud-chat";

export default function ChatPage() {
  const { user, getAccessTokenSilently } = useAuth0();
  if (!user?.sub) return null;

  return <CloudChat key={user.sub} getToken={() => getAccessTokenSilently()} />;
}
```

## Supabase

Cloud accepts only RS256, while Supabase recommends ES256 signing keys and older projects share an HS256 secret. Check the project's JWT signing key first. Anything but RS256 is refused with `JWT token algorithm is not valid` and needs [the server route below](#supabase-without-rs256).

For an RS256 project, the auth rule takes the issuer `https://<project-ref>.supabase.co/auth/v1` and the JWKS endpoint `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`.

```ts title="lib/supabase.ts"
import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
);
```

```tsx title="app/chat/page.tsx"
"use client";

import { useEffect, useState } from "react";
import { CloudChat } from "@/components/cloud-chat";
import { supabase } from "@/lib/supabase";

export default function ChatPage() {
  const [userId, setUserId] = useState<string>();

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  if (!userId) return null;
  return (
    <CloudChat
      key={userId}
      getToken={async () => {
        const { data } = await supabase.auth.getSession();
        return data.session?.user.id === userId
          ? data.session.access_token
          : null;
      }}
    />
  );
}
```

`onAuthStateChange` reports the stored session as soon as it is subscribed. The id check keeps a chat that is still unmounting from sending the next user's token.

### Supabase without RS256

Exchange the Supabase token for a Cloud token on the server, and skip the auth rule:

```ts title="app/api/assistant-ui-token/route.ts"
import { AssistantCloud } from "assistant-cloud";
import { supabase } from "@/lib/supabase";

export async function POST(req: Request) {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!jwt) return new Response("Unauthorized", { status: 401 });

  const { data } = await supabase.auth.getUser(jwt);
  if (!data.user) return new Response("Unauthorized", { status: 401 });

  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId: data.user.id,
    workspaceId: data.user.id,
  });
  const { token } = await cloud.auth.tokens.create();
  return new Response(token);
}
```

In `getToken`, post the access token to this route instead of returning it:

```ts title="lib/cloud-token.ts"
import { supabase } from "@/lib/supabase";

export async function getCloudToken(userId: string): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== userId) return null;
  const response = await fetch("/api/assistant-ui-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${data.session.access_token}` },
  });
  return response.ok ? response.text() : null;
}
```

## Firebase

The rule takes the issuer `https://securetoken.google.com/<project-id>`, the audience `<project-id>`, and the JWKS endpoint `https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`.

```tsx title="app/chat/page.tsx"
"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { CloudChat } from "@/components/cloud-chat";
import { auth } from "@/lib/firebase";

export default function ChatPage() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => onAuthStateChanged(auth, setUser), []);

  if (!user) return null;
  return <CloudChat key={user.uid} getToken={() => user.getIdToken()} />;
}
```

`@/lib/firebase` exports the app's `getAuth(...)` instance. `getIdToken()` refreshes the token when it is about to expire.

## Better Auth

Better Auth uses cookie sessions, so mint the token on the server.

```ts title="app/api/assistant-ui-token/route.ts"
import { headers } from "next/headers";
import { AssistantCloud } from "assistant-cloud";
import { auth } from "@/lib/auth";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId: session.user.id,
    workspaceId: session.user.id,
  });
  const { token } = await cloud.auth.tokens.create();
  return new Response(token);
}
```

```tsx title="app/chat/page.tsx"
"use client";

import { createAuthClient } from "better-auth/react";
import { CloudChat } from "@/components/cloud-chat";
import { getCloudToken } from "@/lib/cloud-token";

const authClient = createAuthClient();

export default function ChatPage() {
  const { data: session } = authClient.useSession();
  if (!session) return null;

  return <CloudChat key={session.user.id} getToken={getCloudToken} />;
}
```

## Auth.js

Version 5 installs as `next-auth@beta`. It needs one more step than Better Auth, because by default the session has no user id. The usual fix, copying `user.id`, is only safe with a database adapter. Without one, Auth.js makes up a new `user.id` at every OAuth sign-in, and the user would find an empty thread list each time. Use the provider's account id then:

```ts title="auth.ts"
import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [GitHub],
  callbacks: {
    jwt({ token, account }) {
      if (account)
        token.id = `${account.provider}:${account.providerAccountId}`;
      return token;
    },
    session({ session, token }) {
      if (token.id) session.user.id = token.id as string;
      return session;
    },
  },
});
```

`account` is set only at sign-in, so anyone who signed in before you added these callbacks has no id until they sign out and in again. Do not store the id in `token.sub`: Auth.js already puts the random `user.id` there, and older sessions would save threads under it.

With a database adapter, `user.id` is the id of the stored user and stays the same. The adapter also changes the default to database sessions:

- Database sessions: replace both callbacks with `session({ session, user }) { session.user.id = user.id; return session; }`.
- JWT sessions: set `session: { strategy: "jwt" }` and use `if (user) token.id = user.id` in the `jwt` callback.

```ts title="app/api/assistant-ui-token/route.ts"
import { AssistantCloud } from "assistant-cloud";
import { auth } from "@/auth";

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId,
    workspaceId: userId,
  });
  const { token } = await cloud.auth.tokens.create();
  return new Response(token);
}
```

In the page, read `const { data: session } = useSession()` from `next-auth/react` under a `SessionProvider`, and render `<CloudChat key={session.user.id} getToken={getCloudToken} />` once `session?.user?.id` is set.

## Protect the chat route

Cloud credentials protect the stored threads, not your model key. Check the session at the top of `app/api/chat/route.ts`, before the model call:

| Provider | Check |
| --- | --- |
| Clerk | `const { userId } = await auth()` from `@clerk/nextjs/server` |
| Better Auth | `await auth.api.getSession({ headers: await headers() })` |
| Auth.js | `(await auth())?.user` |
| Auth0, Supabase, Firebase | Send the token in the transport's `headers` and verify it with the provider's server SDK |

Answer 401 when there is no session.

## Without Cloud

When threads live in your own database, the provider has two jobs: the check above on every `/api/threads` route, and a filter by user id in every query. Verify the owner before each update and delete as well. The storage itself is a `RemoteThreadListAdapter`, covered in [thread-list](../../thread-list/references/remote-adapter.md).

The list may load before the provider knows the user. Reload it when the user changes, with a component inside `AssistantRuntimeProvider`:

```tsx title="components/reload-on-auth.tsx"
"use client";

import { useEffect } from "react";
import { useAui } from "@assistant-ui/react";

export function ReloadOnAuth({ userId }: { userId: string | undefined }) {
  const aui = useAui();
  useEffect(() => {
    if (userId) void aui.threads.reload();
  }, [aui, userId]);
  return null;
}
```

`reload()` against the same adapter object keeps the open thread. To drop the previous user's threads as well, give the runtime component `key={userId}`, as in the Cloud recipes.

Guides: [Clerk](https://www.assistant-ui.com/docs/integrations/auth/clerk), [Better Auth](https://www.assistant-ui.com/docs/integrations/auth/better-auth), [Auth.js](https://www.assistant-ui.com/docs/integrations/auth/next-auth), and for Cloud, [Auth providers](https://www.assistant-ui.com/docs/cloud/auth-providers).
