# Live voice

A voice adapter connects the thread to a live audio session. The user talks, the agent answers with audio, and what both say appears as messages. For speaking into the composer use dictation, and for reading a finished message aloud use speech; both are in [adapters](./adapters.md).

## Contents

- [Choose a provider](#choose-a-provider)
- [OpenAI Realtime](#openai-realtime)
- [Gemini Live](#gemini-live)
- [Controls](#controls)
- [What happens to the transcript](#what-happens-to-the-transcript)
- [Your own provider](#your-own-provider)

## Choose a provider

| Provider | Adapter | The server provides |
| --- | --- | --- |
| OpenAI Realtime | `OpenAIRealtimeVoiceAdapter` | The SDP exchange with OpenAI |
| Gemini Live | `GeminiLiveVoiceAdapter` | A short-lived token |
| LiveKit | From the `with-livekit` example | A room token and an agent worker in the room |
| ElevenLabs | From the `with-elevenlabs-conversational` example | Depends on the agent |
| Anything else | `createVoiceSession` | Whatever your client needs |

The examples install with `npx assistant-ui@latest create my-app -e with-livekit --force`. Both built-in adapters open a separate conversation with the voice model: chat history, instructions and tools are not sent to it. Use LiveKit or your own backend when the voice agent needs them.

Your route hands out paid capacity. Check the user's session and apply a rate limit in it.

## OpenAI Realtime

```tsx title="app/assistant.tsx"
"use client";

import {
  AssistantRuntimeProvider,
  OpenAIRealtimeVoiceAdapter,
} from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { VoiceControl } from "@/components/assistant-ui/elements/voice.aui";

const voice = new OpenAIRealtimeVoiceAdapter({
  exchangeSdp: async (sdp, { signal }) => {
    const response = await fetch("/api/realtime", {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: sdp,
      signal,
    });
    if (!response.ok) throw new Error("Could not connect voice");
    return response.text();
  },
});

export function Assistant() {
  const runtime = useChatRuntime({ adapters: { voice } });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <VoiceControl />
      <main className="h-dvh">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

The route keeps the API key and decides the model, voice and instructions:

```ts title="app/api/realtime/route.ts"
import { auth } from "@/auth";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const body = new FormData();
  body.set("sdp", await request.text());
  body.set(
    "session",
    JSON.stringify({
      type: "realtime",
      model: "gpt-realtime-2.1",
      instructions: "Be concise and conversational.",
      output_modalities: ["audio"],
      audio: {
        input: {
          // Shuts down on February 26, 2027: leave this line out from then on.
          transcription: { model: "gpt-4o-mini-transcribe" },
          turn_detection: {
            type: "server_vad",
            create_response: true,
            interrupt_response: true,
          },
        },
        output: { voice: "marin" },
      },
    }),
  );

  const response = await fetch("https://api.openai.com/v1/realtime/calls", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body,
    signal: request.signal,
  });
  if (!response.ok)
    return new Response("Could not create the session", { status: 502 });
  return new Response(await response.text(), {
    headers: { "Content-Type": "application/sdp" },
  });
}
```

Without `transcription` in the session, the user's side never appears in the thread. OpenAI shuts down `gpt-4o-mini-transcribe` on February 26, 2027, and its documentation names no replacement that works over WebRTC with `server_vad` yet. Request limits for this route are in the [OpenAI Realtime guide](https://www.assistant-ui.com/docs/guides/openai-realtime).

## Gemini Live

```ts title="lib/gemini-voice.ts"
import { GeminiLiveVoiceAdapter } from "@assistant-ui/react";

export const voice = new GeminiLiveVoiceAdapter({
  model: "gemini-3.8-live",
  getToken: async ({ signal }) => {
    const response = await fetch("/api/gemini-live", {
      method: "POST",
      signal,
    });
    if (!response.ok) throw new Error("Could not connect voice");
    const { token } = await response.json();
    return token;
  },
});
```

The route mints an ephemeral token with `@google/genai`. `model` must match the model the token was made for, and voice, instructions and transcription are set in the token's constraints. The complete route is in the [Gemini Live guide](https://www.assistant-ui.com/docs/guides/gemini-live). Google ends a connection after about ten minutes, and the adapter does not reconnect by itself.

## Controls

`npx shadcn@latest add @assistant-ui/voice` installs `VoiceControl`, and `npx shadcn@latest add @assistant-ui/voice-conversation` a full call screen. To build your own:

```tsx title="components/call-button.tsx"
import {
  useAuiState,
  useVoiceControls,
  useVoiceState,
  useVoiceVolume,
} from "@assistant-ui/react";

export function CallButton() {
  const session = useVoiceState();
  const volume = useVoiceVolume();
  // Starting also fails while a tool call waits for the user.
  const isBusy = useAuiState(
    (s) =>
      s.thread.isRunning ||
      s.thread.messages.at(-1)?.status?.type === "requires-action",
  );
  const { connect, disconnect, mute, unmute } = useVoiceControls();

  if (!session)
    return (
      <button disabled={isBusy} onClick={connect}>
        Start voice
      </button>
    );

  return (
    <div>
      <meter value={volume} />
      <span>
        {session.status.type === "starting"
          ? "Connecting"
          : session.mode === "speaking"
            ? "Assistant is speaking"
            : "Listening"}
      </span>
      <button onClick={session.isMuted ? unmute : mute}>
        {session.isMuted ? "Unmute" : "Mute"}
      </button>
      <button onClick={disconnect}>Hang up</button>
    </div>
  );
}
```

- `useVoiceState()` is `undefined` before a session and again as soon as it ends, for any reason. To show why a call failed, report the error inside your adapter or token function.
- `connect()` throws while a reply runs or waits for a tool, so disable the button then. It must be called from a click, over HTTPS or on localhost, or the browser refuses the microphone.
- `useVoiceVolume()` goes from 0 to 1 and changes many times a second. Keep it in a small component.
- `s.thread.capabilities.voice` tells whether an adapter is set.

## What happens to the transcript

- Each finished utterance becomes a normal message with `metadata.modality` `"voice"`. The assistant's text streams while it speaks.
- `LocalRuntime` keeps these messages and saves them through its history adapter. `useChatRuntime` adds them to its messages, so the text model sees them on the next request.
- On an external store they are lost on hang-up unless you implement `onVoiceTranscript(message)` and add the message to your store under the same id.
- During a session the composer sends typed text only if the provider supports it (`session.canSendText`), and then without attachments. Editing, regenerating and other runs are rejected until the call ends.

## Your own provider

`createVoiceSession` handles status, mute and cleanup. Your function connects the client and forwards its events.

```ts title="lib/my-voice-adapter.ts"
import {
  createVoiceSession,
  type RealtimeVoiceAdapter,
} from "@assistant-ui/react";
import { connectVoiceClient } from "@/lib/voice-client";

export const voice: RealtimeVoiceAdapter = {
  connect: (options) =>
    createVoiceSession(options, async (session) => {
      const client = await connectVoiceClient();

      client.onOpen(() => session.setStatus({ type: "running" }));
      client.onClose(() => session.end("finished"));
      client.onError((error: unknown) => session.end("error", error));
      client.onVolume((level: number) => session.emitVolume(level));
      client.onTurn((who: "user" | "agent") =>
        session.emitMode(who === "agent" ? "speaking" : "listening"),
      );
      client.onTranscript(
        (item: { who: "user" | "agent"; text: string; done: boolean }) =>
          session.emitTranscript({
            role: item.who === "agent" ? "assistant" : "user",
            text: item.text,
            isFinal: item.done,
          }),
      );

      return {
        disconnect: () => client.close(),
        mute: () => client.setMicrophone(false),
        unmute: () => client.setMicrophone(true),
      };
    }),
};
```

- `text` is the whole utterance so far, not the newest words. A user transcript appears only once it is final.
- Call `setStatus({ type: "running" })` when audio flows. Until then the session reads as connecting.
- If connecting throws, the session ends with that error. If the user hung up while it was connecting, `disconnect` is called as soon as your function returns.
- Return `sendText(text)` as well if the provider takes typed text. Resolve it when the provider accepts the text, before forwarding the answer, and do not echo the text through `emitTranscript`.
