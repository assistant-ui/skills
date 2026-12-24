# Desktop apps and VS Code

Electron, Tauri and VS Code webviews are React DOM environments, so `@assistant-ui/react` and the installed components work unchanged. The one decision is how the page reaches the model, because a packaged app has no server behind a relative `/api/chat`.

- [Hosted backend](#hosted-backend): works the same in all three.
- [Electron, local](#electron-local): the main process serves the route.
- [Tauri, local](#tauri-local): a Rust command streams over a channel.
- [VS Code extension](#vs-code-extension): the extension host serves the route.

Never put a provider key in the page, a preload script or a `VITE_` variable. Anyone with the app can read it. A key compiled into the binary is no safer, so if you distribute the app on your own key, use a hosted backend. A local setup should use the user's own key, kept in the operating system's secret store.

## Hosted backend

Use this when the app already has a chat API, needs accounts or stored history, or runs on your model key. Give the transport an absolute URL:

```tsx title="src/assistant-runtime.tsx"
import type { ReactNode } from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";

const transport = new AssistantChatTransport({
  api: "https://api.example.com/chat",
});

export function ChatProvider({ children }: { children: ReactNode }) {
  const runtime = useChatRuntime({ transport });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
```

The server must allow the app's origin in its CORS policy and still authenticate the request. Tauri's origin is `tauri://localhost` on macOS and `http://tauri.localhost` on Windows; Electron's is the scheme you serve the page from. Add the API to `connect-src` in the app's Content Security Policy. In Tauri keep `ipc: http://ipc.localhost` there too.

## Electron, local

Serve the page and the chat route from one custom scheme. `/api/chat` is then same-origin, needs no CORS, preload script or IPC, and the runtime is a plain `useChatRuntime()`. This needs Electron 43.7, 44.4 or later.

```ts title="main/main.ts"
import path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, net, protocol, session } from "electron";
import { POST } from "./api/chat";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

const rendererRoot = path.join(__dirname, "renderer");
const devServerUrl = process.env.ELECTRON_RENDERER_URL;

function serveRenderer(url: URL) {
  if (devServerUrl) {
    // Set the parts one by one. A path such as //other.example must not change the host.
    const target = new URL(devServerUrl);
    target.pathname = url.pathname;
    target.search = url.search;
    return net.fetch(target.href);
  }

  const pathname =
    url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const file = path.join(rendererRoot, pathname);
  if (!file.startsWith(rendererRoot + path.sep))
    return new Response("Not found", { status: 404 });
  return net.fetch(pathToFileURL(file).href);
}

app.whenReady().then(() => {
  const chatSession = session.fromPartition("persist:assistant");

  chatSession.protocol.handle("app", (request) => {
    const url = new URL(request.url);
    if (url.host !== "local") return new Response("Not found", { status: 404 });
    if (url.pathname !== "/api/chat") return serveRenderer(url);

    // Electron sets initiatorOrigin; a page cannot forge it.
    const { initiatorOrigin } = request as Request & {
      initiatorOrigin?: string;
    };
    if (request.method !== "POST" || initiatorOrigin !== "app://local")
      return new Response("Forbidden", { status: 403 });
    return POST(request);
  });

  const window = new BrowserWindow({
    webPreferences: {
      session: chatSession,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  void window.loadURL("app://local/");
});
```

`POST` is a route as in [ai-sdk.md](./ai-sdk.md#route-and-page), where you also find tools and instructions. The difference is how it stops. Electron never aborts `request.signal`, so tie the model call to the response body, which is cancelled on Stop, reload and window close:

```ts title="main/api/chat.ts"
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";

export async function POST(request: Request) {
  const messages = await validateUIMessages({
    messages: (await request.json()).messages,
  });
  const abort = new AbortController();
  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages),
    abortSignal: abort.signal,
  });

  const reader = toUIMessageStream({ stream: result.stream }).getReader();
  return createUIMessageStreamResponse({
    stream: new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel(reason) {
        abort.abort(reason);
        return reader.cancel(reason);
      },
    }),
  });
}
```

- Load `app://local/` in development as well. A window that opens the dev server's URL directly never reaches the handler. `ELECTRON_RENDERER_URL` is electron-vite's variable; Electron Forge with Vite defines `MAIN_WINDOW_VITE_DEV_SERVER_URL`. For hot reload, set Vite's `server.hmr.clientPort` to its own port.
- Keep other windows on another session, so only the chat window can load `app://`.
- Links in model output open through `setWindowOpenHandler`. Pass checked `https:` URLs to `shell.openExternal` there.
- Test the packaged build. Origin, file paths and environment differ from development.

The [Electron guide](https://www.assistant-ui.com/docs/guides/electron) adds a request size limit.

## Tauri, local

Tauri has no Node process, so the model call lives in a Rust command that streams over a `Channel`, and the page uses `useLocalRuntime`. The Rust half (the command, cancellation, permissions and CSP) is in the [Tauri guide](https://www.assistant-ui.com/docs/guides/tauri). It handles text only; for tools and attachments use a hosted backend, or extend both sides together. This is the page's half, for a `start_chat` command that returns a request id and sends `delta`, `done` and `error` events, and a `cancel_chat` command:

```ts title="src/tauri-adapter.ts"
import type { ChatModelAdapter } from "@assistant-ui/react";
import { Channel, invoke } from "@tauri-apps/api/core";

type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "done"; reason: string }
  | { type: "error"; message: string };

export const tauriAdapter: ChatModelAdapter = {
  async *run({ messages, context, abortSignal }) {
    abortSignal.throwIfAborted();
    const channel = new Channel<ChatEvent>();
    let fail = (_error: unknown) => {};
    const deltas = new ReadableStream<string>({
      start(controller) {
        fail = (error) => {
          channel.onmessage = () => {};
          controller.error(error);
        };
        channel.onmessage = (event) => {
          if (event.type === "delta") controller.enqueue(event.text);
          else if (event.type === "error") fail(new Error(event.message));
          else {
            fail = () => {};
            controller.close();
          }
        };
      },
    });

    const started = invoke<string>("start_chat", {
      request: {
        system: context.system ?? "",
        messages: messages.flatMap(({ role, content }) => {
          const text = content
            .flatMap((part) => (part.type === "text" ? [part.text] : []))
            .join("\n");
          return text && role !== "system" ? [{ role, content: text }] : [];
        }),
      },
      onEvent: channel,
    });
    started.catch((error) => fail(new Error(String(error))));
    const onAbort = () => fail(abortSignal.reason);
    abortSignal.addEventListener("abort", onAbort, { once: true });

    const reader = deltas.getReader();
    let text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        text += value;
        yield { content: [{ type: "text", text }] };
      }
    } finally {
      abortSignal.removeEventListener("abort", onAbort);
      // Also covers Stop pressed before the command returned its id.
      await started
        .then((requestId) => invoke("cancel_chat", { requestId }))
        .catch(() => {});
    }
  },
};
```

Pass it to `useLocalRuntime(tauriAdapter)`. A packaged app started from the Finder or Explorer does not see your shell's environment variables, so load the key explicitly.

## VS Code extension

`@assistant-ui/vscode` tunnels `fetch` from the webview to the extension host over `postMessage`. A route handler written for Next.js then runs in the host as it is, and `request.signal` works. Start new extensions from the template: `npx assistant-ui@latest create my-extension -t vscode` (coding agents add `--force`), open the folder and press F5. In an existing extension:

```bash
npm install @assistant-ui/vscode @assistant-ui/react @assistant-ui/ai-sdk ai @ai-sdk/openai zod react react-dom
```

```ts title="src/extension.ts"
import { renderWebviewHtml, serveWebviewHost } from "@assistant-ui/vscode/host";
import * as vscode from "vscode";
import { POST } from "./api/chat/route";

export function activate(context: vscode.ExtensionContext) {
  const root = vscode.Uri.joinPath(context.extensionUri, "dist", "webview");

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(view) {
      view.webview.options = {
        enableScripts: true,
        localResourceRoots: [root],
      };
      const host = serveWebviewHost(view.webview, {
        routes: { "/api/chat": { POST } },
        // A string, because VS Code would encode a Uri a second time.
        openExternal: (url) =>
          vscode.env.openExternal(url as unknown as vscode.Uri),
        storage: context.globalState,
      });
      view.onDidDispose(() => host.dispose());
      view.webview.html = renderWebviewHtml(view.webview, {
        scripts: [vscode.Uri.joinPath(root, "main.js")],
        styles: [
          vscode.Uri.joinPath(root, "app.css"),
          vscode.Uri.joinPath(root, "main.css"),
        ],
        title: "Assistant",
        surface: "sidebar",
        scriptType: "classic",
      });
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("myExtension.chat", provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}
```

```tsx title="src/webview/main.tsx"
import "./zod-jitless";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import {
  installLinkInterceptor,
  vscodeFetch,
} from "@assistant-ui/vscode/webview";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { createRoot } from "react-dom/client";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";

installLinkInterceptor();

const transport = new AssistantChatTransport({ fetch: vscodeFetch });

function Assistant() {
  const runtime = useChatRuntime({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-screen">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}

createRoot(document.getElementById("root")!).render(<Assistant />);
```

```ts title="src/webview/zod-jitless.ts"
import { config } from "zod";

// Otherwise zod's first schema trips the webview's Content Security Policy.
config({ jitless: true });
```

- Declare a `webview` view with the id `myExtension.chat` under `contributes.views` in `package.json`.
- Bundle twice: the host as CommonJS with `vscode` external, the webview as one classic script with `process.env.NODE_ENV` replaced. Copy the template's `scripts/build.mts` and `src/webview/app.css`; the CSS imports `@assistant-ui/vscode/theme.css`, which follows the user's color theme.
- Keep the key in `context.secrets`.
- To keep threads after the window closes, use `createLocalStorageAdapter({ storage: createVSCodeStorage() })` as in [ai-sdk.md](./ai-sdk.md#threads-and-history), with `createVSCodeStorage` from `@assistant-ui/vscode/webview`.
- Only `useChatRuntime` and code that takes a `fetch` function can use the bridge. `useDataStreamRuntime` and `useAssistantTransportRuntime` call the global `fetch` and cannot reach the host.
- Remote images are blocked, because an image URL in model output could leak the chat. Allow hosts you trust with `imgSrc` in `renderWebviewHtml`.
- Downloads and the Web Speech API do not work in a webview.
