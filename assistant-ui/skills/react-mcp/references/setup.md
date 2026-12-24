# Manager setup

Options for connectors and the manager, where data is stored, and how to read and drive the manager from code.

- [Connector and server options](#connector-and-server-options)
- [Manager options](#manager-options)
- [Storage](#storage)
- [Switching users](#switching-users)
- [State](#state)
- [Methods](#methods)
- [Reading resources](#reading-resources)

## Connector and server options

`defineConnector` checks the id and returns the object. `aui.mcp.addCustomServer` takes the same fields except `id` and `icon`, and creates the id.

| Field | Meaning |
| --- | --- |
| `id` | Unique, without `__`. Part of tool names, storage keys and the OAuth state, so do not change it later |
| `name`, `url`, `icon` | What the user sees, and the Streamable HTTP endpoint |
| `auth` | `none`, `bearer` or `oauth`, see [oauth.md](./oauth.md) |
| `requireApproval` | Default on. `false` lets the server's tools run without asking |
| `elicitation` | Default on. `false` tells the server that you cannot answer form requests |
| `connectionTimeout` | Milliseconds for connecting plus listing tools. Overrides the manager's value |
| `cache` | `{ defaultTtlMs }` for the client's response cache |

## Manager options

`McpManagerResource` goes into the `mcp` scope of an `AuiConfig`, on `AssistantRuntimeProvider` or on an `AuiProvider` below it.

| Option | Default |
| --- | --- |
| `connectors` | none. Keep the array at module scope |
| `storage` | `McpLocalStorage()` |
| `oauthRedirectUri` | `/mcp/callback` on the current origin |
| `autoConnect` | `true` |
| `connectionTimeout` | none |

With `autoConnect`, a server connects on its own when it needs no sign-in or when usable credentials are stored. Other servers wait for `connect()`. Nothing retries after a failure, so always show a connect button.

Do not write `window.location.origin` in the component body to build `oauthRedirectUri`. A client component also renders on the server, where `window` does not exist. Use a public environment variable for a different address.

Without a chat runtime above it, the manager still works, and you call tools yourself through `callTool`.

## Storage

One storage object holds custom servers and all credentials.

| Storage | Use |
| --- | --- |
| `McpLocalStorage({ keyPrefix })` | Prototypes. Tokens are plain text that any script on the page can read. Keys start with `aui-mcp:` |
| `McpMemoryStorage()` | Tests, or sessions that should forget everything on reload |
| `McpCustomStorage({ ... })` | Production: your own endpoint, protected by the user's session |

```ts title="app/mcp-storage.ts"
import {
  McpCustomStorage,
  type MCPCustomServerRecord,
  type MCPPersistedAuthState,
} from "@assistant-ui/react-mcp";

const request = async (path: string, method: string, body?: unknown) => {
  const response = await fetch(`/api/mcp${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`MCP storage: ${response.status}`);
  return response;
};

export const createMcpStorage = (userId: string) =>
  McpCustomStorage({
    scopeId: `user:${userId}`,
    loadCustomServers: async (): Promise<MCPCustomServerRecord[]> =>
      (await request("/servers", "GET")).json(),
    saveCustomServers: async (records) => {
      await request("/servers", "PUT", records);
    },
    loadAuthState: async (serverId): Promise<MCPPersistedAuthState | null> =>
      (await request(`/auth/${encodeURIComponent(serverId)}`, "GET")).json(),
    saveAuthState: async (serverId, state) => {
      await request(`/auth/${encodeURIComponent(serverId)}`, "PUT", state);
    },
    clearAuthState: async (serverId) => {
      await request(`/auth/${encodeURIComponent(serverId)}`, "DELETE");
    },
  });
```

- Answer `null` with status 200 when no auth state exists. A failed load puts the server into the `error` state.
- Custom server records can contain bearer tokens that users typed in, so protect both kinds of data.
- Store each object as it is. Credentials carry the `serverUrl` they belong to, and without that field they are never used.
- If `loadCustomServers` fails, the manager keeps new servers in memory and does not save them, so that it cannot overwrite a list it never saw. Remount to retry.
- The client runs in the page, so it always holds the tokens it uses in memory. Server storage protects them at rest, not from a script running in the page.

## Switching users

`scopeId` names whose data the storage holds. When it changes, the manager drops the old servers, loads the new ones and reconnects, so a per-user `scopeId` as above handles an account switch:

```tsx title="app/mcp-provider.tsx"
"use client";

import { AuiConfig, AuiProvider, useAui } from "@assistant-ui/react";
import { McpManagerResource } from "@assistant-ui/react-mcp";
import { useMemo, type ReactNode } from "react";
import { createMcpStorage } from "./mcp-storage";

export function McpProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const storage = useMemo(() => createMcpStorage(userId), [userId]);
  const aui = useAui();
  const config = AuiConfig({ mcp: McpManagerResource({ storage }) });

  return (
    <AuiProvider extends={aui} config={config}>
      {children}
    </AuiProvider>
  );
}
```

Without a `scopeId`, replacing the storage keeps the previous user's servers loaded, and the next change writes them into the new storage. `McpLocalStorage` derives its scope from `keyPrefix`, so on a shared machine give each user a prefix.

## State

Read with `useAuiState` from `@assistant-ui/react`.

| Selector | Value |
| --- | --- |
| `s.mcp.isHydrated` | Custom servers have been loaded |
| `s.mcp.servers`, `s.mcp.connectors`, `s.mcp.customServers` | All servers, the presets, the added ones |
| `s.mcpServer.connectionState` | `disconnected`, `authRequired`, `authPending`, `connecting`, `connected` or `error` |
| `s.mcpServer.lastError` | `{ message }` or `null` |
| `s.mcpServer.tools` | `{ name, description, inputSchema }[]` with the server's own names |
| `s.mcpServer.authorizationUrl` | The sign-in address, while one is waiting |

`s.mcpServer` exists only below a server scope: inside `McpManagerPrimitive.Connectors` or `CustomServers`, or below `<McpServerByIdProvider id="issues">`.

## Methods

Get them from `useAui()` and call them in event handlers.

| Call | Effect |
| --- | --- |
| `aui.mcp.addCustomServer({ name, url, auth })` | Adds and saves a server, and resolves to its id |
| `aui.mcp.removeServer(id)` | Removes a custom server and its credentials. Throws for a connector |
| `aui.mcp.server({ id })` | The methods of one server, below |
| `.connect()`, `.disconnect()` | Opens or closes the connection |
| `.callTool(name, args)` | Calls a tool by its original name, without asking the user |
| `.listResources({ cursor })`, `.readResource(uri)` | Raw MCP results, typed `unknown` |

`addCustomServer` resolves when `aui.mcp.server({ id })` can find the new server. Servers with `none` or a `bearer` token connect by themselves. For OAuth the user presses connect.

`addCustomServer` does not validate the address. The add form does, so check the URL yourself when you skip the form.

## Reading resources

```tsx title="components/resource-list.tsx"
"use client";

import { useAui } from "@assistant-ui/react";
import { useState } from "react";

type Resource = { uri: string; name: string };
type ResourcePage = { resources: Resource[]; nextCursor?: string };

export function ResourceList({ serverId }: { serverId: string }) {
  const aui = useAui();
  const [resources, setResources] = useState<Resource[]>([]);

  const load = async () => {
    const server = aui.mcp.server({ id: serverId });
    const all: Resource[] = [];
    let cursor: string | undefined;
    do {
      const page = (await server.listResources(
        cursor ? { cursor } : undefined,
      )) as ResourcePage;
      all.push(...page.resources);
      cursor = page.nextCursor;
    } while (cursor);
    setResources(all);
  };

  return (
    <div>
      <button type="button" onClick={() => void load()}>
        Load resources
      </button>
      <ul>
        {resources.map((resource) => (
          <li key={resource.uri}>{resource.name}</li>
        ))}
      </ul>
    </div>
  );
}
```

`listResources` and `readResource` throw while the server is not `connected`.
