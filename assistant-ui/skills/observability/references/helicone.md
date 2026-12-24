# Helicone

Helicone sits between your server and the model provider and logs each request with its cost, latency, prompt and answer. There is no tracing code: only the provider's base URL and a header change. It sees single requests, not the tree of an agent run. For that, use [Langfuse](./langfuse.md) or [LangSmith](./langsmith.md).

## OpenAI through the proxy

```bash title=".env.local"
HELICONE_API_KEY=sk-helicone-...
OPENAI_API_KEY=sk-...
```

```ts title="lib/openai.ts"
import { createOpenAI } from "@ai-sdk/openai";

export const openai = createOpenAI({
  baseURL: "https://oai.helicone.ai/v1",
  headers: { "Helicone-Auth": `Bearer ${process.env.HELICONE_API_KEY}` },
});
```

Import this `openai` in the chat route instead of the one from `@ai-sdk/openai`. The provider still sends `OPENAI_API_KEY` as the `Authorization` header, and Helicone passes it on. Streaming and tool calls work as before.

Add the user and the conversation per request:

```ts title="app/api/chat/route.ts"
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { openai } from "@/lib/openai";
import { getSession } from "@/lib/session";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const { id, messages }: { id: string; messages: UIMessage[] } =
    await req.json();

  const result = streamText({
    model: openai("gpt-6-luna"),
    messages: await convertToModelMessages(messages),
    abortSignal: req.signal,
    headers: {
      "Helicone-User-Id": session.userId,
      "Helicone-Session-Id": id,
      "Helicone-Session-Name": "chat",
      "Helicone-Property-Environment": process.env.NODE_ENV,
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

| Header | Effect |
| --- | --- |
| `Helicone-Auth` | Your Helicone key. Required on every request. |
| `Helicone-User-Id` | Cost and usage per user |
| `Helicone-Session-Id`, `Helicone-Session-Name` | Groups the requests of one conversation |
| `Helicone-Property-<Name>` | A custom filter |
| `Helicone-Omit-Request`, `Helicone-Omit-Response` | Set to `true` to keep the body out of the log |

## The AI gateway

Helicone maintains the proxy but no longer develops it, and recommends its AI gateway. The gateway is one OpenAI-compatible endpoint for many providers, with fallbacks. It takes your Helicone key, and the provider keys are stored in Helicone or billed through it:

```ts title="lib/gateway.ts"
import { createOpenAI } from "@ai-sdk/openai";

export const gateway = createOpenAI({
  baseURL: "https://ai-gateway.helicone.ai/v1",
  apiKey: process.env.HELICONE_API_KEY!,
});
```

Choose it for a new integration when you want Helicone to hold the provider keys or to switch models without code changes. Keep the proxy when requests must use your own provider account directly. The gateway only serves the models in [Helicone's registry](https://helicone.ai/models), under its names, so check that the model is listed.

## Gotchas

- **Requests are missing from the dashboard.** The route still imports `openai` from `@ai-sdk/openai`. Import your configured provider.
- **401 from the provider.** The proxy needs both keys. `Helicone-Auth` does not replace `OPENAI_API_KEY`.
- **Another provider** has its own proxy URL, for example `https://anthropic.helicone.ai/v1` with `createAnthropic`. See Helicone's [AI SDK page](https://docs.helicone.ai/getting-started/integration-method/vercelai).
- **Helicone sits in the request path.** An outage or a wrong key there stops the chat, which is not the case with Langfuse or LangSmith.
