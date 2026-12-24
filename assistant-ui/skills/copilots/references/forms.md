# Forms

`useAssistantForm` from `@assistant-ui/react-hook-form` replaces `useForm` from React Hook Form. It returns the same object and gives the model the form's values plus three tools: `set_form_field`, `submit_form`, and `reset_form`.

```bash
npm install @assistant-ui/react-hook-form react-hook-form
```

## Recipe

```tsx title="components/signup-form.tsx"
"use client";

import {
  useAssistantContext,
  useAssistantInstructions,
} from "@assistant-ui/react";
import { useAssistantForm } from "@assistant-ui/react-hook-form";

type Signup = { name: string; email: string; plan: string };

export function SignupForm({
  onSave,
}: {
  onSave: (values: Signup) => Promise<void>;
}) {
  const form = useAssistantForm<Signup>({
    defaultValues: { name: "", email: "", plan: "free" },
  });
  const { errors } = form.formState;

  useAssistantInstructions(
    "Help the user fill the signup form. Ask for missing values. plan is free, pro, or team.",
  );
  useAssistantContext({
    getContext: () => {
      const messages = Object.entries(errors).map(
        ([name, error]) => `${name}: ${error?.message || error?.type}`,
      );
      return messages.length ? `Form errors:\n${messages.join("\n")}` : "";
    },
  });

  return (
    <form noValidate onSubmit={form.handleSubmit(onSave)}>
      <input
        aria-label="Name"
        {...form.register("name", { required: "Name is required" })}
      />
      <input
        aria-label="Email"
        type="email"
        {...form.register("email", { required: "Email is required" })}
      />
      <select aria-label="Plan" {...form.register("plan")}>
        <option value="free">Free</option>
        <option value="pro">Pro</option>
        <option value="team">Team</option>
      </select>
      <button type="submit">Sign up</button>
    </form>
  );
}
```

Render it below `AssistantRuntimeProvider`, next to the `Thread`. The provider needs `sendAutomaticallyWhen`, and the route has to forward `system` and `tools`; both are in [SKILL.md](../SKILL.md).

Two parts of the recipe fill gaps in what the model gets on its own:

- **It sees field names and values only.** Labels, option lists, and rules are not sent, so describe them in the instructions.
- **It is not told why a submit failed.** `submit_form` reports only that fields are invalid. The context above adds the messages. Browser validation, such as `type="email"`, blocks a submit before React Hook Form runs and leaves no message, so the form sets `noValidate` and keeps every rule in `register` or a resolver.

## What the tools do

| Tool | Behavior |
| --- | --- |
| `set_form_field({ name, value })` | Sets a mounted field, marks it dirty, and validates it when typing would under the form's `mode`. `items[0].name` and `items.0.name` both work. Refuses unknown, unmounted, and sensitive fields |
| `submit_form()` | Asks the user, then submits the real `<form>` element, so native validation and your `handleSubmit` both run. The result waits for your handler |
| `reset_form()` | Asks the user, then restores the default values |

`ToolFallback` in the stock `Thread` shows Allow and Deny for the two approvals. To skip one, set `assistant: { tools: { submit_form: { requireApproval: false } } }`. Do that for `reset_form` too when the runtime cannot pause a tool for the user.

A renderer of your own for either tool has to answer the pending approval, or the call never ends:

```tsx title="components/submit-form-tool.tsx"
"use client";

import type { ToolCallMessagePartProps } from "@assistant-ui/react";

export function SubmitFormTool({
  interrupt,
  resume,
}: ToolCallMessagePartProps) {
  if (!interrupt) return <p>Submitting the form</p>;
  return (
    <div>
      <p>Submit this form?</p>
      <button type="button" onClick={() => resume({ approved: true })}>
        Submit
      </button>
      <button type="button" onClick={() => resume({ approved: false })}>
        Cancel
      </button>
    </div>
  );
}
```

Pass it as `assistant: { tools: { submit_form: { render: SubmitFormTool } } }`. Define renderers outside the component.

## Sensitive fields

The model neither sees nor sets password inputs, or inputs whose `autocomplete` is `current-password`, `new-password`, `one-time-code`, or starts with `cc-`. Detection uses the DOM element, found for a `Controller` field by its `name` attribute. List everything else yourself, including values without an input:

```tsx
import { useAssistantForm } from "@assistant-ui/react-hook-form";

type Profile = { name: string; taxId: string };

export function useProfileForm() {
  return useAssistantForm<Profile>({
    defaultValues: { name: "", taxId: "" },
    assistant: { sensitiveFields: ["taxId"] },
  });
}
```

Naming a parent path hides everything below it.

## Gotchas

| Symptom | Cause and fix |
| --- | --- |
| `submit_form` returns "Unable retrieve the form element" | The inputs are not inside a `<form>` element, or not linked to it with the `form` attribute |
| "You tried to define a tool with the name set_form_field, but it already exists" | Two assistant forms are mounted. Mount one at a time, or use plain `useForm` for the others |
| The model does not know a field exists | Its value is `undefined`. Give every field a default value |
| "The form has no field named ..." | The field is on another step or tab and not mounted, or it is sensitive |
| The assistant fills one field and stops | `sendAutomaticallyWhen` is missing on the runtime |

For state that is not a form, such as a canvas or a board, use an interactable: [interactables.md](./interactables.md).
