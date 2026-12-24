# Authorization

How a request proves who it is, which threads it can reach, and how to set up each of the three client modes. Code for each auth provider is in [auth-integrations](./auth-integrations.md).

- [Hosts and credentials](#hosts-and-credentials)
- [Users and workspaces](#users-and-workspaces)
- [Choose how the browser gets a token](#choose-how-the-browser-gets-a-token)
- [Token endpoint](#token-endpoint)
- [Auth rules](#auth-rules)
- [Changing user or workspace](#changing-user-or-workspace)
- [Anonymous visitors and sign-in](#anonymous-visitors-and-sign-in)
- [Before production](#before-production)
- [Errors](#errors)

## Hosts and credentials

| Host | Caller | Credential |
| --- | --- | --- |
| `https://proj-<id>.assistant-api.com` | Browser, React Native, Ink | Anonymous session, provider JWT, or a token your server minted |
| `https://backend.assistant-api.com` | Your server | API key, `sk_aui_proj_…` |

Each host refuses the other's credentials. The API key client uses the backend host by default, so do not pass it the `proj-…` URL.

An API key can read and write every thread in the project, as any user. Create it under **Settings › API keys** or with the [CLI](./api-and-cli.md#cli), store it as `ASSISTANT_API_KEY`, and construct that client only in server code. It is shown once.

## Users and workspaces

Threads belong to a workspace, not to a user. Everyone who sends the same workspace id sees the same threads.

| Credential | User | Workspace |
| --- | --- | --- |
| Anonymous | Generated `usr_anon_…` id | The same id |
| Provider JWT through an auth rule | The token's `sub` | `sub` |
| API key, or a token minted with one | `userId` | `workspaceId` |

Choose the workspace id by who should see the conversations:

| Goal | `workspaceId` |
| --- | --- |
| Private chats | `userId` |
| Private chats, separate in each organization | `${orgId}_${userId}` |
| One shared list for a team | `orgId` |

An auth rule always produces private chats. The other two need the token endpoint. Ids are 1 to 255 characters without whitespace. Changing the scheme later does not move existing threads; they stay in their old workspace.

## Choose how the browser gets a token

1. The provider issues RS256 JWTs with a public JWKS URL, and private chats are enough: add an auth rule and return the provider's token from `authToken`. No server code.
2. Anything else: a [token endpoint](#token-endpoint). This covers cookie sessions (Better Auth, Auth.js, your own), HS256 or ES256 tokens, opaque tokens and organization workspaces.
3. No sign-in: `anonymous: true`.

`authToken` returns `Promise<string | null>`. The client calls it before the first request and again 30 seconds before the token expires, and shares one pending call between requests.

## Token endpoint

The server checks its own session and mints a five-minute token for that user and workspace:

```ts title="app/api/assistant-ui-token/route.ts"
import { AssistantCloud } from "assistant-cloud";
import { getSession } from "@/lib/session";

export async function POST() {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const cloud = new AssistantCloud({
    apiKey: process.env.ASSISTANT_API_KEY!,
    userId: session.userId,
    workspaceId: session.orgId
      ? `${session.orgId}_${session.userId}`
      : session.userId,
  });
  const { token } = await cloud.auth.tokens.create();
  return new Response(token);
}
```

`getSession` stands for the app's own session check. Take both ids from that session, never from the request body: whoever chooses them chooses whose threads to read.

```ts title="lib/cloud-token.ts"
export async function getCloudToken(): Promise<string | null> {
  const response = await fetch("/api/assistant-ui-token", { method: "POST" });
  return response.ok ? response.text() : null;
}
```

Return `null` when the endpoint refuses. Returning the body of an error page instead fails with `Unable to determine the token expiry`.

## Auth rules

Add a rule under **Settings › Access** with the provider's issuer, JWKS URL and, if the token has one, audience.

- The rule matches on `iss` exactly, trailing slash included. A rule with an audience also needs that value in the token's `aud`.
- The token must be signed with RS256 and have a `kid` in its header.
- **Name claim** is optional. It puts a display name on the dashboard instead of the user id.

## Changing user or workspace

A runtime keeps loaded threads in memory. When another person signs in or the organization changes, it needs a new client. The simplest way is to give the component that owns the client and the runtime a `key`, so React mounts a fresh one:

```tsx title="app/assistant.tsx"
"use client";

import { useState, type ReactNode } from "react";
import { AssistantCloud, AssistantRuntimeProvider } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { getCloudToken } from "@/lib/cloud-token";

function CloudRuntime({ children }: { children: ReactNode }) {
  const [cloud] = useState(
    () =>
      new AssistantCloud({
        baseUrl: process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!,
        authToken: getCloudToken,
      }),
  );
  const runtime = useChatRuntime({ cloud });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}

export function Assistant({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  return <CloudRuntime key={workspaceId}>{children}</CloudRuntime>;
}
```

If the runtime has to stay mounted, create the new client with `useMemo` keyed by the user and workspace, and pass the same key as `scopeId` to `useChatRuntime`, `useLocalRuntime` or `AISDKThreads` from the first render. Without `scopeId`, uploaded attachments and message ids of the previous account stay cached.

For a client used outside a runtime, call `cloud.auth.invalidate()` when the session changes.

## Anonymous visitors and sign-in

The browser keeps an anonymous identity in `localStorage` for 30 days, extended on every visit. After sign-in, move what the visitor wrote into the user's workspace:

```ts title="lib/claim-threads.ts"
import { AssistantCloud, readAnonymousRefreshToken } from "assistant-cloud";
import { getCloudToken } from "@/lib/cloud-token";

const baseUrl = process.env.NEXT_PUBLIC_ASSISTANT_BASE_URL!;

export async function claimVisitorThreads() {
  const refreshToken = readAnonymousRefreshToken(baseUrl);
  if (!refreshToken) return 0;
  const cloud = new AssistantCloud({ baseUrl, authToken: getCloudToken });
  const { moved } = await cloud.threads.claim({ refresh_token: refreshToken });
  return moved;
}
```

Call it once, after sign-in and before the signed-in runtime mounts, or call `aui.threads.reload()` afterwards. The threads keep their ids. An anonymous client cannot claim.

Anonymous visitors count as active users of the plan. React Native and Ink have no `localStorage`, so every launch is a new visitor; use `authToken` there.

## Before production

Both of these are open in a new project. Set them under **Settings › Access**, or with `npx assistant-ui cloud projects set`:

- **Anonymous access** is on. Turn it off when the app requires sign-in.
- **Allowed origins** is empty, which allows every website. List your origins, one per line, such as `https://app.example.com` or `https://*.preview.example.com`. A wildcard does not match the base domain, ports must match, and `http` works only for localhost. Changes take up to a minute.

## Errors

The server answers `{ "error": "…" }`, which `CloudAPIError` exposes as `code`.

| Status and message | Cause |
| --- | --- |
| 401 `JWT token has expired` | The provider handed out an expired token |
| 403 `No auth rule matches the JWT iss and aud claims` | Compare the token's `iss` and `aud` with the rule |
| 403 `JWT token algorithm is not valid` | Not RS256. Use the token endpoint. |
| 403 `JWT header is missing kid` | The token cannot name its JWKS key. Use the token endpoint. |
| 403 `Origin does not match project ID` | The credential went to the wrong host |
| 403 `Anonymous access is not allowed` | Anonymous access is off |
| 403 `Unknown or expired API key` | The key was revoked or has expired |
| 403 `Invalid Aui-Workspace-Id header` | `workspaceId` is missing or contains whitespace |
| 429 `rate_limited` | Too many anonymous sessions from one address: 30 new ones per minute |
| Blocked by CORS | The page's origin is not in **Allowed origins** |

For anonymous sessions the last messages appear only in the network tab. The client throws a plain `Authorization failed`, without a `code`, when it cannot get a session.

The full list is on [Authentication](https://www.assistant-ui.com/docs/cloud/authorization). See also [Users and workspaces](https://www.assistant-ui.com/docs/cloud/users-and-workspaces) and [Anonymous sessions](https://www.assistant-ui.com/docs/cloud/anonymous-sessions).
