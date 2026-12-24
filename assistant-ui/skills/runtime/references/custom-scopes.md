# Custom scopes

`thread`, `composer` and the other scopes are built with two small packages that your app can use too. A custom scope puts your own state next to the chat: components read it with `useAuiState((s) => s.documents...)`, change it through `aui.documents`, and it can talk to the other scopes, for example to tell the model what is open.

Write one when the state belongs to the chat and has to reach the model context, tool UI or several components under one provider. For a flag that a few components share, `useState` or the store you already have is enough.

## Contents

- [The two packages](#the-two-packages)
- [A scope with a list](#a-scope-with-a-list)
- [Provide it](#provide-it)
- [Read and change it](#read-and-change-it)
- [One item as its own scope](#one-item-as-its-own-scope)
- [Rules](#rules)
- [Talking to other scopes](#talking-to-other-scopes)
- [Without React](#without-react)

## The two packages

- `@assistant-ui/tap` turns a hook into a **resource**: `resource(useCounter)` returns a function, and calling it describes an instance without running anything. Inside, the hooks from `react` work as usual, but there is no JSX; the hook returns state and methods.
- `@assistant-ui/store` mounts resources as named scopes.

Install both, in the versions the web package already uses, so that only one copy of each exists:

```bash
npm install @assistant-ui/store @assistant-ui/tap
npm ls @assistant-ui/store @assistant-ui/tap
```

`AuiConfig`, `AuiProvider` and the three hooks come from `@assistant-ui/react`. The helpers for writing scopes come from `@assistant-ui/store`.

## A scope with a list

```ts title="lib/documents.ts"
import {
  useAssistantClientRef,
  useAssistantEmit,
  useClientLookup,
  type ClientOutput,
} from "@assistant-ui/store";
import { resource, withKey } from "@assistant-ui/tap";
import { useEffect, useMemo, useState } from "react";

export type DocumentState = { id: string; title: string; text: string };

declare module "@assistant-ui/store" {
  interface ScopeRegistry {
    documents: {
      methods: {
        getState: () => {
          documents: readonly DocumentState[];
          openId: string | null;
        };
        document: (
          lookup: { index: number } | { id: string },
        ) => ClientOutput<"document">;
        add: (document: DocumentState) => void;
        open: (id: string | null) => void;
      };
      events: { "documents.opened": { id: string } };
    };
    document: {
      methods: {
        getState: () => DocumentState;
        setText: (text: string) => void;
      };
      meta: { source: "documents"; query: { index: number } };
    };
  }
}

const useDocument = ({
  document,
  onChange,
}: {
  document: DocumentState;
  onChange: (next: DocumentState) => void;
}): ClientOutput<"document"> => ({
  getState: () => document,
  setText: (text) => onChange({ ...document, text }),
});

const DocumentClient = resource(useDocument);

const useDocuments = ({
  initial = [],
}: {
  initial?: readonly DocumentState[];
}): ClientOutput<"documents"> => {
  const [documents, setDocuments] = useState(initial);
  const [openId, setOpenId] = useState<string | null>(null);
  const emit = useAssistantEmit();
  const clientRef = useAssistantClientRef();

  const lookup = useClientLookup(
    documents.map((document) =>
      withKey(
        document.id,
        DocumentClient({
          document,
          onChange: (next) =>
            setDocuments((all) =>
              all.map((d) => (d.id === next.id ? next : d)),
            ),
        }),
      ),
    ),
  );

  // Tells the model which document is open.
  const open = documents.find((document) => document.id === openId);
  const system = open && `The open document is "${open.title}":\n${open.text}`;
  useEffect(() => {
    if (!system) return;
    return clientRef.current!.modelContext.register({
      getModelContext: () => ({ system }),
    });
  }, [clientRef, system]);

  const state = useMemo(
    () => ({ documents: lookup.state, openId }),
    [lookup.state, openId],
  );

  return {
    getState: () => state,
    document: (by) => lookup.get("id" in by ? { key: by.id } : by),
    add: (document) => setDocuments((all) => [...all, document]),
    open: (id) => {
      setOpenId(id);
      if (id !== null) emit("documents.opened", { id });
    },
  };
};

export const Documents = resource(useDocuments);
```

What each part does:

- The `ScopeRegistry` declaration gives `s.documents` and `aui.documents` their types. The return type of `getState` is the state; everything else is an action. `ClientOutput<"documents">` checks the hook against it.
- `useClientLookup` mounts one resource per item and returns their states and a `get` by index or key. Every element needs `withKey`. For items that keep their own state, `useClientList` also offers `add` and gives each item a `remove`.
- `useAssistantEmit` sends an event. Its name starts with the name of the scope that emits it.
- `useAssistantClientRef` reaches the scopes around this one.

## Provide it

```tsx title="app/providers.tsx"
import {
  AssistantRuntimeProvider,
  AuiConfig,
  useLocalRuntime,
} from "@assistant-ui/react";
import type { ReactNode } from "react";
import { agentAdapter } from "@/lib/agent-adapter";
import { Documents } from "@/lib/documents";

const config = AuiConfig({ documents: Documents({}) });

export function Providers({ children }: { children: ReactNode }) {
  const runtime = useLocalRuntime(agentAdapter);
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

The state lives as long as the provider. A config built during render works as well and keeps the state, while its arguments update. Without a runtime, `<AuiProvider config={config}>` at the top does the same.

## Read and change it

```tsx title="components/open-document.tsx"
import { useAui, useAuiEvent, useAuiState } from "@assistant-ui/react";

export function OpenDocument() {
  const aui = useAui();
  const openId = useAuiState((s) => s.documents.openId);
  const title = useAuiState(
    (s) =>
      s.documents.documents.find((d) => d.id === s.documents.openId)?.title,
  );

  useAuiEvent("documents.opened", ({ id }) => {
    console.log("opened", id);
  });

  if (openId === null) return null;
  return (
    <section>
      <h2>{title}</h2>
      <button onClick={() => aui.documents.open(null)}>Close</button>
    </section>
  );
}
```

The [selector rules](./state-hooks.md#useauistate) are the same as for built-in scopes.

## One item as its own scope

`Derived` points a scope at one item of another, which is how `message` relates to `thread`. Components below read `s.document` without knowing the index.

```tsx title="components/document-list.tsx"
import {
  AuiConfig,
  AuiProvider,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import { Derived } from "@assistant-ui/store";
import type { ReactNode } from "react";

function DocumentScope({
  index,
  children,
}: {
  index: number;
  children: ReactNode;
}) {
  const aui = useAui();
  const config = AuiConfig({
    document: Derived({
      source: "documents",
      query: { index },
      get: (aui) => aui.documents.document({ index }),
    }),
  });
  return (
    <AuiProvider extends={aui} config={config}>
      {children}
    </AuiProvider>
  );
}

function DocumentTitle() {
  const title = useAuiState((s) => s.document.title);
  return <li>{title}</li>;
}

export function DocumentList() {
  const count = useAuiState((s) => s.documents.documents.length);
  return (
    <ul>
      {Array.from({ length: count }, (_, index) => (
        <DocumentScope key={index} index={index}>
          <DocumentTitle />
        </DocumentScope>
      ))}
    </ul>
  );
}
```

`source` and `query` have to match the `meta` in the declaration. Selecting the length means the list renders again only when items come or go.

## Rules

- **`getState` returns a memoized value.** Build it with `useMemo`, or every read looks like a change.
- **Return a new object of methods from each run of the hook**, as a plain object literal does. The store wakes readers when a resource returns something new. Do not memoize that object, and do not read state from a ref in `getState`.
- **Method names cannot be** `source`, `query`, `name`, `call`, `apply` or `bind`. A scope cannot be called `optional`, `subscribe` or `on`.
- **Pick a scope name that is not taken**, including the built-in ones listed in [state-hooks](./state-hooks.md#scopes).
- **The set of scopes of a provider with only `Derived` entries is fixed.** Changing it throws in development; give the provider a new `key` instead.
- **A state change runs the whole resource tree of that provider again**, unlike React, where only the component and its children render. Keep the hooks cheap and move heavy work into `useMemo`.
- Effects run in the order in which the hooks are called, and `useLayoutEffect` behaves like `useEffect`.

## Talking to other scopes

`clientRef.current` holds the client of the provider the scope lives in. It is empty while the hook runs for the first time and on the server, so use it only in effects and methods.

To react to a neighbor's changes, subscribe in an effect with `clientRef.current!.subscribe(...)` and read `clientRef.current!.thread.getState()` inside.

If your scope needs another one that the app may not have configured, attach a transform that adds it:

```ts title="lib/audit-log.ts"
import { attachTransformScopes, type ClientOutput } from "@assistant-ui/store";
import { resource } from "@assistant-ui/tap";
import { Documents } from "@/lib/documents";

declare module "@assistant-ui/store" {
  interface ScopeRegistry {
    auditLog: { methods: { record: (entry: string) => void } };
  }
}

const useAuditLog = (): ClientOutput<"auditLog"> => ({
  record: (entry) => console.log(entry),
});

attachTransformScopes(useAuditLog, (scopes, parent) => {
  if (!scopes.documents && parent.documents.source === null)
    scopes.documents = Documents({});
});

export const AuditLog = resource(useAuditLog);
```

A scope without `getState`, like this one, has actions but no readable state.

## Without React

`createTapRoot` from `@assistant-ui/tap` runs a resource on its own, which is the simplest way to test one:

```ts title="lib/counter.test.ts"
import {
  createTapRoot,
  flushTapSync,
  resource,
  useResource,
} from "@assistant-ui/tap";
import { useState } from "react";
import { expect, it } from "vitest";

const useCounter = (initial: number) => {
  const [count, setCount] = useState(initial);
  return { count, increment: () => setCount((n) => n + 1) };
};
const Counter = resource(useCounter);

it("counts", () => {
  const root = createTapRoot(function Root() {
    return useResource(Counter(1));
  });
  flushTapSync(() => root.getValue().increment());
  expect(root.getValue().count).toBe(2);
  root.unmount();
});
```

`createAssistantClient` from `@assistant-ui/store/client` does the same for a whole config. The full API is in the [store](https://www.assistant-ui.com/docs/store/quickstart) and [tap](https://www.assistant-ui.com/docs/tap/quickstart) docs.
