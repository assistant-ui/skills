# Model providers, gateways and local models

The model is chosen on the server. The page and the runtime stay the same whichever you use; only the `model` line of the route in [ai-sdk.md](./ai-sdk.md#route-and-page) changes.

## Switch the provider

| Provider | Package and import | `model` | Environment variable |
| --- | --- | --- | --- |
| OpenAI | `openai` from `@ai-sdk/openai` | `openai("gpt-6-luna")` | `OPENAI_API_KEY` |
| Anthropic | `anthropic` from `@ai-sdk/anthropic` | `anthropic("claude-sonnet-5")` | `ANTHROPIC_API_KEY` |
| Google Gemini | `google` from `@ai-sdk/google` | `google("gemini-3.8-flash")` | `GOOGLE_GENERATIVE_AI_API_KEY` |
| Azure OpenAI | `azure` from `@ai-sdk/azure` | `azure("<deployment name>")` | `AZURE_RESOURCE_NAME`, `AZURE_API_KEY` |
| Amazon Bedrock | `bedrock` from `@ai-sdk/amazon-bedrock` | `bedrock("us.anthropic.claude-sonnet-5")` | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| Google Vertex AI | `vertex` from `@ai-sdk/google-vertex` | `vertex("gemini-3.8-flash")` | `GOOGLE_VERTEX_PROJECT`, `GOOGLE_VERTEX_LOCATION` |
| Groq | `groq` from `@ai-sdk/groq` | `groq("openai/gpt-oss-120b")` | `GROQ_API_KEY` |

Keep the key in `.env.local` without a `NEXT_PUBLIC_` prefix. Install provider packages of the major that matches `ai` 7: the current release of each.

## Let the user choose the model

The [model selector](https://www.assistant-ui.com/elements/model-selector) element registers its value with the runtime, and it arrives in the request body as `config.modelName`. Map it through a list on the server, because the field comes from the browser:

```ts title="app/api/chat/model.ts"
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";

const models = {
  fast: openai("gpt-6-luna"),
  careful: anthropic("claude-sonnet-5"),
};

export const pickModel = (config?: { modelName?: string }) =>
  models[config?.modelName as keyof typeof models] ?? models.fast;
```

## Show reasoning

`toUIMessageStream` forwards reasoning by default, and `Thread` renders it. The provider still has to send it. OpenAI only returns a summary when asked:

```ts title="app/api/chat/options.ts"
import type { OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";

// Pass to streamText as `providerOptions`.
export const providerOptions = {
  openai: {
    reasoningEffort: "low",
    reasoningSummary: "auto",
  } satisfies OpenAILanguageModelResponsesOptions,
};
```

## OpenAI-compatible servers and gateways

Local model servers and most gateways copy OpenAI's Chat Completions API. Create a provider with their address, and select the model with `.chat()`:

```ts title="lib/model.ts"
import { createOpenAI } from "@ai-sdk/openai";

const local = createOpenAI({
  baseURL: "http://localhost:11434/v1",
  apiKey: "unused",
});

export const model = local.chat("gpt-oss:20b");
```

- Calling the provider directly, as in `local("...")`, uses OpenAI's Responses API, which many of these servers do not have. The usual symptom is a 404.
- Always set `apiKey`. When it is missing, the provider reads `OPENAI_API_KEY` and fails if that is unset, or sends your OpenAI key to the other server if it is set.

| Gateway | `baseURL` | Authentication | Choose it for |
| --- | --- | --- | --- |
| [OpenRouter](https://openrouter.ai/) | `https://openrouter.ai/api/v1` | `apiKey` | Many models on one bill. Model ids look like `anthropic/claude-sonnet-5` |
| [Portkey](https://portkey.ai/) | `https://api.portkey.ai/v1` | Header `x-portkey-api-key`, plus `x-portkey-virtual-key` or `x-portkey-config`. Set `apiKey` to any text | Fallback and caching rules kept outside the code |
| [LiteLLM Proxy](https://docs.litellm.ai/docs/simple_proxy) | Your own server | `apiKey`, a virtual key | Self-hosting, or a key and budget per customer |
| [Bifrost](https://docs.getbifrost.ai/) | Your own server, `http://<host>:8080/openai` | `apiKey`, a virtual key. With gateway auth on, send `Authorization: Basic <gateway credentials>` and `x-bf-vk: <virtual key>` as headers instead | An open source Go gateway with failover, and budgets and rate limits per key |

Pass extra headers with `headers` in `createOpenAI`. A gateway key can spend money, so it belongs in the route, never in the page. To record requests rather than route them, see [observability](../../observability/SKILL.md).

## A ChatGPT plan instead of an API key

For local development, requests can run on the user's ChatGPT plan through the login that OpenAI's Codex CLI stores in `~/.codex/auth.json`. The community tool `openai-oauth` serves that login as an OpenAI-compatible API on the same machine:

```bash
npx @openai/codex login
npx openai-oauth
```

```ts title="lib/model.ts"
import { createOpenAI } from "@ai-sdk/openai";

const chatgpt = createOpenAI({
  baseURL: "http://127.0.0.1:10531/v1",
  apiKey: "unused",
});

export const model = chatgpt("gpt-6-luna");
```

The proxy prints the models the plan includes. Its AI SDK packages require `ai` 6, so with `ai` 7 use the proxy. Suggest this only for the user's own machine: `openai-oauth` is unofficial, and anyone who can reach the port spends the user's plan, so keep it on `127.0.0.1` and use an API key for anything deployed.
