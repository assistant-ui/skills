# Server management UI

Start with the copied dialog. Compose the primitives when servers belong on a settings page or need another layout. All of it must render below the manager.

- [The dialog](#the-dialog)
- [Your own server list](#your-own-server-list)
- [The add form](#the-add-form)
- [Elicitation forms](#elicitation-forms)
- [Cards for single tools](#cards-for-single-tools)

## The dialog

```bash
npx shadcn@latest add @assistant-ui/mcp-config
```

`<McpConfigDialog />` from `@/components/assistant-ui/elements/mcp-config.aui` lists connectors and custom servers with their connect, sign-in and remove controls, and has the add form. Pass an element as `children` to replace the trigger button. It does not render elicitation forms.

## Your own server list

```tsx title="app/settings/mcp/server-list.tsx"
"use client";

import {
  McpManagerPrimitive,
  McpServerPrimitive,
} from "@assistant-ui/react-mcp";

const ServerCard = () => (
  <McpServerPrimitive.Root className="border p-3 data-[has-error]:border-red-500">
    <McpServerPrimitive.Icon className="size-5" />
    <McpServerPrimitive.Name /> <McpServerPrimitive.Status />
    <McpServerPrimitive.Error role="alert" />
    <McpServerPrimitive.ConnectButton>Connect</McpServerPrimitive.ConnectButton>
    <McpServerPrimitive.OAuthLink>Sign in</McpServerPrimitive.OAuthLink>
    <McpServerPrimitive.DisconnectButton>
      Disconnect
    </McpServerPrimitive.DisconnectButton>
    <McpServerPrimitive.RemoveButton>Remove</McpServerPrimitive.RemoveButton>
    <ul>
      <McpServerPrimitive.Tools>
        {(tool) => <li title={tool.description}>{tool.name}</li>}
      </McpServerPrimitive.Tools>
    </ul>
  </McpServerPrimitive.Root>
);

export const ServerList = () => (
  <McpManagerPrimitive.Root>
    <McpManagerPrimitive.Connectors>
      {() => <ServerCard />}
    </McpManagerPrimitive.Connectors>
    <McpManagerPrimitive.CustomServers>
      {() => <ServerCard />}
    </McpManagerPrimitive.CustomServers>
  </McpManagerPrimitive.Root>
);
```

- `Connectors` and `CustomServers` take a render function, which receives `{ server }` if you need the state, and set the server scope for everything inside.
- The buttons and the link render nothing in states where they do not apply. `RemoveButton` never shows for a connector. `Error` and `Icon` render nothing without content.
- Style with `data-connection-state`, `data-kind` and `data-has-error` on `McpServerPrimitive.Root`, and `data-mcp-hydrated` on `McpManagerPrimitive.Root`.
- For one known server outside a list, wrap the card in `<McpServerByIdProvider id="issues">`.
- To let users connect only your connectors, leave out `CustomServers` and the add form.

## The add form

```tsx title="app/settings/mcp/add-server.tsx"
"use client";

import {
  McpAddFormPrimitive,
  McpManagerPrimitive,
} from "@assistant-ui/react-mcp";
import { useState } from "react";

export function AddServer() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  if (!open) {
    return (
      <McpManagerPrimitive.AddCustomTrigger onClick={() => setOpen(true)}>
        Add server
      </McpManagerPrimitive.AddCustomTrigger>
    );
  }
  return (
    <McpAddFormPrimitive.Root onSubmitted={close} onCancel={close}>
      <label>
        Name <McpAddFormPrimitive.NameField />
      </label>
      <label>
        URL <McpAddFormPrimitive.UrlField />
      </label>
      <label>
        Sign-in <McpAddFormPrimitive.AuthSelect />
      </label>
      <McpAddFormPrimitive.AuthFields />
      <McpAddFormPrimitive.Error role="alert" />
      <McpAddFormPrimitive.Submit>Add</McpAddFormPrimitive.Submit>
      <McpAddFormPrimitive.Cancel>Cancel</McpAddFormPrimitive.Cancel>
    </McpAddFormPrimitive.Root>
  );
}
```

`AddCustomTrigger` is only a button, so you keep the open state. `AuthSelect` starts on OAuth. `AuthFields` shows a token or scopes input to match it. To design those inputs yourself, pass it a render function that receives `{ authType }`, and place `McpAddFormPrimitive.BearerTokenField` or `ScopesField` inside so that they stay part of the form.

The form checks the name, the address and the token. It cannot set `requireApproval`, `elicitation` or a client id. Call `aui.mcp.addCustomServer` for those.

## Elicitation forms

A connected server can ask the user for fields in the middle of a tool call, and the call waits until you answer. Render the open requests of every server near the composer:

```tsx title="components/mcp-elicitations.tsx"
"use client";

import {
  McpElicitationPrimitive,
  McpManagerPrimitive,
  McpServerPrimitive,
} from "@assistant-ui/react-mcp";

type FieldSchema = {
  type?: string;
  title?: string;
  enum?: string[];
};

const Requests = () => (
  <McpElicitationPrimitive.Items>
    {() => (
      <McpElicitationPrimitive.Root role="group">
        <McpServerPrimitive.Name /> <McpElicitationPrimitive.Message />
        <McpElicitationPrimitive.Fields>
          {({ name, schema, value, setValue }) => {
            const field = schema as FieldSchema;
            const text = value == null ? "" : String(value);
            return (
              <label>
                {field.title ?? name}
                {field.type === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={value === true}
                    onChange={(event) => setValue(event.target.checked)}
                  />
                ) : field.enum ? (
                  <select
                    value={text}
                    onChange={(event) => setValue(event.target.value)}
                  >
                    {!field.enum.includes("") && <option value="" />}
                    {field.enum.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={text}
                    onChange={(event) => setValue(event.target.value)}
                  />
                )}
              </label>
            );
          }}
        </McpElicitationPrimitive.Fields>
        <McpElicitationPrimitive.Error role="alert" />
        <McpElicitationPrimitive.Accept>Send</McpElicitationPrimitive.Accept>
        <McpElicitationPrimitive.Decline>
          Decline
        </McpElicitationPrimitive.Decline>
        <McpElicitationPrimitive.Cancel>Cancel</McpElicitationPrimitive.Cancel>
      </McpElicitationPrimitive.Root>
    )}
  </McpElicitationPrimitive.Items>
);

export const McpElicitations = () => (
  <>
    <McpManagerPrimitive.Connectors>
      {() => <Requests />}
    </McpManagerPrimitive.Connectors>
    <McpManagerPrimitive.CustomServers>
      {() => <Requests />}
    </McpManagerPrimitive.CustomServers>
  </>
);
```

- Numbers may stay text: a valid numeric string is converted. Booleans must be set as booleans.
- An empty string counts as unanswered, unless the schema allows it.
- `Accept` is disabled while a required field is missing or a value is invalid.

If you do not want to build a form, set `elicitation: false` on the server.

## Cards for single tools

A toolkit entry cannot use the name of a connected MCP tool, because the manager already registers it and the duplicate throws. Branch in the thread's fallback instead:

```tsx title="components/mcp-tool-card.tsx"
"use client";

import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import { getMcpToolName } from "@assistant-ui/react-mcp";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";

const GET_ISSUE = getMcpToolName("issues", "get_issue");

type Issue = { title: string };

export const McpToolCard: ToolCallMessagePartComponent = (part) => {
  const issue = part.result?.structuredContent as Issue | undefined;
  if (part.toolName !== GET_ISSUE || !issue) return <ToolFallback {...part} />;
  return <p>{issue.title}</p>;
};
```

```tsx title="app/chat.tsx"
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { McpToolCard } from "@/components/mcp-tool-card";

export const Chat = () => <Thread components={{ ToolFallback: McpToolCard }} />;
```

Falling back to `ToolFallback` until there is a result keeps its Allow and Deny buttons. If you replace those too, the request arrives as `interrupt.payload` with `type: "mcp-tool-approval"`, `serverId`, `serverName`, `toolName` and `arguments`. Answer it with `resume({ approved: true })` or `resume({ approved: false })`.

`result` is the raw MCP `CallToolResult`, and a tool error shows as `result.isError`.
