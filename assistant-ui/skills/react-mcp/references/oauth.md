# Sign-in for MCP servers

How a server's `auth` works, what happens during OAuth, and how to read a failure. The callback page itself is in [SKILL.md](../SKILL.md).

## Auth types

| `auth` | Use |
| --- | --- |
| `{ type: "none" }` | Open servers. They connect as soon as the manager mounts |
| `{ type: "bearer", token }` | A token the user types into the add form, sent as `Authorization: Bearer` |
| `{ type: "oauth", scopes, clientId, clientSecret }` | Everything after `type` is optional. Without `clientId` the client registers itself with the authorization server |

- Never put your own token into a connector's `bearer` auth. The array is part of the client bundle.
- A bearer token from the add form is saved inside the custom server record, so treat the output of `saveCustomServers` as a secret.
- The `authorizationEndpoint`, `tokenEndpoint` and `registrationEndpoint` fields in the type have no effect. The MCP server must publish its OAuth metadata, and the client discovers the endpoints from there.

## What happens

1. `connect()` gets a 401, discovers the authorization server, and registers a client or uses your `clientId`. PKCE is always used.
2. The server's state becomes `authRequired`, and `authorizationUrl` is set.
3. The user follows `McpServerPrimitive.OAuthLink` and signs in.
4. The provider redirects to `oauthRedirectUri`. The server id is inside the OAuth `state`, so one callback page serves every server.
5. `McpOAuthCallback` checks `state`, exchanges the code, stores the tokens and connects. `onComplete(serverId)` runs.

Later visits connect without a sign-in, and expired tokens are refreshed when the server answers 401.

Discovery, registration and the token exchange are `fetch` calls from the page. The authorization server must allow your origin through CORS, not only the MCP server.

## The callback page

- It must be served at `oauthRedirectUri`, by default `/mcp/callback`, and render the same manager with the same connectors and storage.
- Render it once and do not navigate away before `onComplete`. The code works a single time.

For your own markup, pass a render function as `children`, or call `useMcpOAuthCallback({ onComplete, onError })`. Both give `{ status, serverId, error }`, where `status` is `idle`, `running`, `done` or `error`.

`OAuthLink` opens a new tab. The sign-in then finishes in that tab, and the first one keeps showing `authRequired` until it is reloaded. Pressing connect there starts a second sign-in instead. To stay in one tab, pass a target, and in the copied dialog set it on the link in the copied file:

```tsx title="components/authorize-link.tsx"
import { McpServerPrimitive } from "@assistant-ui/react-mcp";

export const AuthorizeLink = () => (
  <McpServerPrimitive.OAuthLink target="_self">
    Sign in
  </McpServerPrimitive.OAuthLink>
);
```

## A pre-registered client

Some authorization servers do not let clients register themselves. Register your app there once, with your callback address as the redirect URI, and pass its id:

```ts title="app/connectors.ts"
import { defineConnector } from "@assistant-ui/react-mcp";

export const connectors = [
  defineConnector({
    id: "crm",
    name: "CRM",
    url: "https://crm.example.com/mcp",
    auth: {
      type: "oauth",
      scopes: ["contacts.read"],
      clientId: process.env.NEXT_PUBLIC_CRM_CLIENT_ID!,
    },
  }),
];
```

Register it as a public client, which has no secret. A `clientSecret` would be readable by every visitor. Users who add servers by hand cannot enter a client id in the add form, so such a server has to be a connector.

## Connection states

| State | Meaning | Offer |
| --- | --- | --- |
| `disconnected` | Not connected | Connect |
| `connecting` | Connecting or listing tools | Disconnect |
| `authRequired` | Waiting for the user to sign in | the OAuth link |
| `authPending` | Finishing the sign-in | Disconnect |
| `connected` | Tools are registered | Disconnect |
| `error` | See `lastError.message` | Connect |

The `McpServerPrimitive` buttons already appear only in the states where they work.

## Errors

| Message contains | Cause and fix |
| --- | --- |
| `must use HTTPS or loopback HTTP` | A `bearer` or `oauth` server on plain `http://`. Use HTTPS |
| `has saved authentication for a different URL` | The server's `url` changed, or the storage dropped `serverUrl`. The user signs in again |
| `timed out while connecting` or `while listing tools` | `connectionTimeout` passed |
| `key "…" not found` in the callback | The connector is not in this page's manager, or this browser has not stored the custom server |
| `no pending OAuth authorization request` | The stored request is gone: cleared storage, another browser, or an old link. Start again |
| `OAuth state does not match` | A newer sign-in replaced this one. Start again |
| `authorization was interrupted before completion` | The server was reconnected or removed during the sign-in |
| `failed to load saved authentication` | Your `loadAuthState` threw |
