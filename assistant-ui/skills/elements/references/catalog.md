# Catalog

Every item in the web registry, each listed once. Install one with `npx shadcn@latest add @assistant-ui/<item>`; the setup is in [SKILL.md](../SKILL.md#install). React Native and Vue have their own, smaller registries: see [react-native](../../react-native/SKILL.md) and [vue](../../vue/SKILL.md).

Contents: [Runtime-connected](#runtime-connected), [Renderers and general components](#renderers-and-general-components), [Standalone](#standalone), [UI primitives](#ui-primitives), [App files](#app-files), [Support items](#support-items)

**Which twin.** These names exist twice, once connected and once with an `elements-` prefix, usually with the same component name: `voice`, `voice-conversation`, `task-card`, `agent-status`, `reasoning`, `conversation-map`, `message-timing`, `context-display`, `thread-list`, `tool-group`, `shiki-highlighter`, `mermaid-diagram`, `sources`, `model-selector`, `directive-text`. Take the plain name when the data is in the thread, and the prefixed one when you hold the data.

**Docs page.** `https://www.assistant-ui.com/elements/<slug>`, where the slug is the item name without `elements-`. Add `.mdx` for Markdown. Three exceptions: `voice` is at `orb`, `threadlist-sidebar` is at `thread-list-sidebar`, and the trajectory items are at `https://www.assistant-ui.com/ui/trajectory-ui`.

## Runtime-connected

Files are `components/assistant-ui/elements/<item>.aui.tsx`. Details are in [aui-elements.md](./aui-elements.md).

| Item | Main exports | For |
| --- | --- | --- |
| `thread` | `Thread` | The complete chat |
| `thread-list` | `ThreadList`, `ThreadListRoot`, `ThreadListItems`, `ThreadListArchived` | Conversation history with search, rename, archive and delete |
| `threadlist-sidebar` | `ThreadListSidebar` | `ThreadList` in a shadcn sidebar |
| `assistant-modal` | `AssistantModal` | Floating chat button and window |
| `assistant-sidebar` | `AssistantSidebar` | Your page and a chat side by side, resizable |
| `attachment` | `ComposerAddAttachment`, `ComposerAttachments`, `UserMessageAttachments` | Attachment button, previews and message tiles |
| `follow-up-suggestions` | `ThreadFollowupSuggestions` | Suggestion chips after a reply |
| `reasoning` | `Reasoning`, `ReasoningRoot`, `ReasoningTrigger`, `ReasoningContent`, `ReasoningText` | Collapsible reasoning |
| `tool-fallback` | `ToolFallback` | Default tool call UI with approvals and questions |
| `tool-group` | `ToolGroupRoot`, `ToolGroupTrigger`, `ToolGroupContent` | Collapsible wrapper for consecutive tool calls |
| `task-card` | `TaskCard`, `TaskGroup` | Subagent calls with nested transcripts |
| `agent-status` | `AgentStatus`, `TaskTray` | Pill and list of the thread's tasks |
| `sources` | `Sources`, `SourceIcon` | One link or document badge per source part |
| `quote` | `QuoteBlock`, `SelectionToolbar`, `ComposerQuotePreview` | Quote selected text into the composer |
| `message-timing` | `MessageTiming` | Time to first token, total and speed per reply |
| `context-display` | `ContextDisplay` | Token use against the context window |
| `model-selector` | `ModelSelector` | Model and effort picker that sends the choice |
| `composer-trigger-popover` | `ComposerTriggerPopover` | Menu for `@` mentions and `/` commands |
| `directive-text` | `DirectiveText` | Mentions drawn as chips in messages |
| `conversation-map` | `ConversationMapAui` | Rail with one tick per turn |
| `voice` | `VoiceOrb`, `VoiceControl` | Voice session orb and controls |
| `voice-conversation` | `VoiceConversation` | Call screen for a voice session |
| `mcp-config` | `McpConfigDialog` | Dialog to connect MCP servers |

## Renderers and general components

| Item | File in `components/assistant-ui/` | Main exports | For |
| --- | --- | --- | --- |
| `markdown-text` | `elements/markdown-text.tsx` | `MarkdownText` | Markdown in assistant messages |
| `shiki-highlighter` | `elements/shiki-highlighter.aui.tsx` | `SyntaxHighlighter` | Shiki code blocks for `MarkdownText` |
| `syntax-highlighter` | `elements/syntax-highlighter.tsx` | `SyntaxHighlighter` | Prism code blocks for `MarkdownText` |
| `mermaid-diagram` | `elements/mermaid-diagram.aui.tsx` | `MermaidDiagram` | Mermaid fences for `MarkdownText` |
| `image` | `elements/image.tsx` | `Image` | Image parts with preview and zoom |
| `file` | `elements/file.tsx` | `File` | File parts with download, audio and video |
| `generative-ui` | `elements/generative-ui.tsx` | `styledGenerativeUILibrary` | Styled library for UI that a model composes |
| `heat-graph` | `elements/heat-graph.tsx` | `HeatGraph` | Activity per day over the last year |
| `logos` | `elements/logos.tsx` | `ClaudeLogo`, `OpenAILogo`, `GeminiLogo` | Provider logos as SVG |
| `tooltip-icon-button` | `elements/tooltip-icon-button.tsx` | `TooltipIconButton` | Icon button with a tooltip label |
| `trajectory-ui-transcript` | `trajectory-ui/transcript.tsx` | `TrajectoryTranscript` | Transcript of a coding agent run |
| `trajectory-ui-core` | `trajectory-ui/trajectory.ts` | `parseTrajectory`, `readAtif` | The trajectory types and parser alone |

`markdown-text` and the highlighters are covered in [markdown](../../markdown/SKILL.md), `generative-ui` in [generative-ui](../../generative-ui/SKILL.md), and `heat-graph` and the trajectory items in [utilities](./utilities.md).

## Standalone

Files are `components/assistant-ui/elements/<name>.tsx`, with the name as in the item without `elements-`. Props and usage are in the file linked under each heading.

### Messages and reasoning

Usage: [standalone-messages.md](./standalone-messages.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-loading-state` | `GenerationLoader` | Pixel loader before the first token |
| `elements-thinking-indicator` | `ThinkingIndicator` | Status line with elapsed time |
| `elements-typing-indicator` | `TypingIndicator` | Three dots |
| `elements-reasoning` | `ReasoningRoot` and 4 parts | Collapsible reasoning text |
| `elements-reasoning-panel` | `ReasoningPanel` | Reasoning as titled steps |
| `elements-reasoning-effort` | `ReasoningEffort` | Effort levels with budget used |
| `elements-streaming-text` | `StreamingText` | Words that appear one by one |
| `elements-message-pair` | `MessagePair` | A question and its streaming answer |
| `elements-message-attachment` | `MessageAttachments` | Attachments on a sent message |
| `elements-day-separator` | `DaySeparator` | A transcript with day headers and times |
| `elements-speaker-identity` | `SpeakerIdentity` | A transcript with several agents |
| `elements-confidence-marker` | `ConfidenceMarker` | Claims underlined by how well they are supported |
| `elements-message-timing` | `MessageTiming` | A row of labeled timing values |
| `elements-directive-text` | `createDirectiveText` | Mentions as chips, with your own formatter |
| `elements-message-actions` | `MessageActions` | Copy, rate, regenerate, more |
| `elements-message-branches` | `MessageBranches` | Step through alternative answers |
| `elements-regenerate-menu` | `RegenerateMenu` | Regenerate with another model |
| `elements-edit-message` | `EditMessage` | Edit a sent message in place |
| `elements-suggestions` | `Suggestions` | Prompt pills or list |
| `elements-quote-reply` | `QuoteReply` | A fixed selection with a quote toolbar |
| `elements-feedback-dialog` | `FeedbackDialog` | Ask why after a thumbs down |
| `elements-message-queue` | `MessageQueue` | Messages waiting for the current run |
| `elements-error-state` | `ErrorState` | Failure notice with retry |
| `elements-stopped-run` | `StoppedRun` | Partial answer with continue |
| `elements-guardrail-notice` | `GuardrailNotice` | Refusal with alternatives |

### Tools and code

Usage: [standalone-tools.md](./standalone-tools.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-tool-call` | `ToolCall` | One call with request and result |
| `elements-tool-group` | `ToolGroup` | Parallel calls in one row |
| `elements-tool-timeline` | `ToolTimeline` | A session as verbs, targets and file stats |
| `elements-run-activity` | `RunActivity` | Commentary and tools above a final answer |
| `elements-tool-error` | `ToolError` | A failed call with retry and skip |
| `elements-computer-use` | `ComputerUse` | The screen an agent controls |
| `elements-terminal-block` | `TerminalBlock` | Command output with exit code |
| `elements-code-diff` | `CodeDiff` | A small diff from parsed lines |
| `elements-reviewable-diff` | `ReviewableDiff` | Accept or discard each hunk |
| `elements-file-tree` | `FileTree` | Changed files with line counts |
| `elements-code-runner` | `CodeRunner` | A snippet with a run button and output |
| `elements-shiki-highlighter` | `SyntaxHighlighter` | A Shiki code block |
| `elements-permission-grant` | `PermissionGrant` | Grant a capability for a session or always |
| `elements-elicitation-form` | `ElicitationForm` | Fields an MCP server asks for |
| `elements-mcp-server-panel` | `McpServerPanel` | Connected servers and their tools |

### Knowledge and media

Usage: [standalone-knowledge.md](./standalone-knowledge.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-web-search` | `WebSearch` | A query and its results |
| `elements-sources` | `Sources` | A collapsible list of sources |
| `elements-inline-citation` | `InlineCitation`, `Citation` | Numbered citation with a preview |
| `elements-link-preview` | `LinkPreview` | A URL as a card |
| `elements-retrieval-chunks` | `RetrievalChunks` | Retrieved passages with scores |
| `elements-document-reference` | `DocumentReference` | Quotes from a document by page |
| `elements-memory-chips` | `MemoryChips` | Remembered facts the user can remove |
| `elements-research-report` | `ResearchReport` | An outline that fills in |
| `elements-image-generation` | `ImageGeneration` | Placeholder while an image is made |
| `elements-image-gallery` | `ImageGallery` | Image grid with a lightbox |
| `elements-geo-map` | `GeoMap` | Places and routes on a tiled map |
| `elements-map-answer` | `MapAnswer` | Pins on a stylized sketch |

### Structured output

Usage: [standalone-output.md](./standalone-output.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-data-table` | `DataTable` | Typed columns, sorting, narrow layout |
| `elements-chart` | `Chart` | One area, line or bar series |
| `elements-number-ticker` | `NumberTicker` | A number that rolls to its value |
| `elements-activity-graph` | `ActivityGraph` | Activity per day with a title |
| `elements-media-player` | `AudioPlayer`, `VideoPlayer` | Audio and video |
| `elements-artifact-card` | `ArtifactCard` | A generated document as a card |
| `elements-web-preview` | `WebPreview` | Browser frame around your iframe |
| `elements-diagram` | `Diagram` | Zoom frame around a graphic |
| `elements-mermaid-diagram` | `MermaidDiagram`, `MermaidZoom` | A Mermaid diagram from code |
| `elements-flow-graph` | `FlowGraph` | Nodes and edges on a grid you lay out |
| `elements-math-block` | `MathBlock`, `Frac`, `Sup`, `Sub` | Math steps written in JSX |
| `elements-spec-sheet` | `SpecSheet` | Labeled values of one object |
| `elements-comparison-card` | `ComparisonCard` | Options side by side with a pick |
| `elements-timeline` | `Timeline` | Past, current and future events |
| `elements-job-progress` | `JobProgress` | Weighted stages of a long job |
| `elements-score-breakdown` | `ScoreBreakdown` | A score by criterion |

### Agents

Usage: [standalone-agents.md](./standalone-agents.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-agent-plan` | `AgentPlan` | A fixed plan worked through in order |
| `elements-todo-list` | `TodoList` | A list that changes during the run |
| `elements-subagent-list` | `SubagentList` | Parallel workers with progress |
| `elements-task-card` | `TaskCard` | One delegated task |
| `elements-agent-status` | `AgentStatus` | A status pill |
| `elements-approval-card` | `ApprovalCard` | Approve or deny an action |
| `elements-option-list` | `OptionList` | Pick one or several answers |
| `elements-question-flow` | `QuestionFlow` | Several questions, one at a time |
| `elements-recommendation-card` | `RecommendationCard` | A proposal to accept |
| `elements-agent-card` | `AgentCard` | An agent's profile and endpoint |
| `elements-agent-handoff` | `AgentHandoff` | Control passing between agents |
| `elements-background-inbox` | `BackgroundInbox` | Runs elsewhere and their results |
| `elements-checkpoint-history` | `CheckpointHistory` | Points to restore |
| `elements-schedule-card` | `ScheduleCard` | A recurring run |
| `elements-trace-waterfall` | `TraceWaterfall` | Spans of a run on a time axis |
| `elements-cost-meter` | `CostMeter` | Cost by model |
| `elements-quota-banner` | `QuotaBanner` | Remaining quota |

### Composer, voice and app

Usage: [standalone-thread.md](./standalone-thread.md)

| Item | Main exports | For |
| --- | --- | --- |
| `elements-composer` | `Composer` and 17 parts | Parts for an input with menus and attachments |
| `elements-mobile-composer` | `MobileComposer` | Input with quick actions for phones |
| `elements-draft-restore` | `DraftRestore` | Offer an unsent draft |
| `elements-prompt-library` | `PromptLibrary` | Saved prompts with search |
| `elements-model-selector` | `ModelSelectorRoot` and 11 parts | Model dropdown without a runtime |
| `elements-model-picker` | `ModelPicker` | Model list grouped by family |
| `elements-context-display` | `ContextDisplayRing`, `ContextDisplayBar`, `ContextDisplayText` | Token use as ring, bar or text |
| `elements-context-breakdown` | `ContextBreakdown` | What fills the context window |
| `elements-voice` | `VoiceOrb` | The voice orb |
| `elements-voice-conversation` | `VoiceConversation` | A call screen |
| `elements-read-aloud` | `ReadAloud` | Playback controls with word highlight |
| `elements-chat-panel` | `ChatPanel` and 5 parts | A picture of a chat |
| `elements-empty-state` | `EmptyState` and 4 parts | A greeting screen |
| `elements-scroll-anchor` | `ScrollAnchor` | A scripted scrolling demo |
| `elements-canvas-split` | `CanvasSplit` and 6 parts | Chat beside a document |
| `elements-connection-state` | `ConnectionState` | Dropped and resumed connection |
| `elements-shared-conversation` | `SharedConversation` | A read-only transcript |
| `elements-thread-list` | `ThreadList` | A list of conversations |
| `elements-thread-search` | `ThreadSearch` | Search conversations |
| `elements-conversation-search` | `ConversationSearch` | Search inside one conversation |
| `elements-conversation-map` | `ConversationMap` | Rail with one tick per turn |
| `elements-launcher-bubble` | `LauncherBubble` | Floating button with starter prompts |
| `elements-command-palette` | `CommandPalette` | Searchable commands |
| `elements-settings-panel` | `SettingsPanel` | Model, prompt, temperature, toggles |
| `elements-onboarding` | `Onboarding` | First run tour |

## UI primitives

Files are `components/ui/<item>.tsx`.

| Item | Main export | For |
| --- | --- | --- |
| `diff-viewer` | `DiffViewer` | Patch strings or two file versions, unified or split |
| `dot-matrix` | `DotMatrix` | 5 by 5 status indicator |
| `number-roll` | `NumberRoll` | Inline number that rolls |
| `select` | `Select` | Select |
| `tabs` | `Tabs` | Tabs |
| `accordion` | `Accordion` | Accordion |
| `badge` | `Badge` | Badge |
| `direction` | `DirectionProvider` | Right-to-left provider |

## App files

These write into `app/`. Do not install them over a route or page you already have.

| Item | Writes |
| --- | --- |
| `ai-sdk-backend` | `app/api/chat/route.ts` for the AI SDK |
| `ai-sdk-backend-resumable` | The same route with resumable streams |
| `chat/b/ai-sdk-quick-start/json` | `app/assistant.tsx`, `thread` and the route. The CLI's `init` installs it |
| `eve-chat` | `app/page.tsx` for an Eve agent, installed with the Eve CLI |
| `eve-ask-question` | Eve's `ask_question` tool outside the tool group |

## Support items

The items above install most of these when they need them. You rarely add one yourself.

| Item | Contains |
| --- | --- |
| `utils` | `cn` in `lib/utils.ts`. Install it if `@/lib/utils` is missing |
| `elements-surfaces` | Shared class strings, `ShimmerLabel` and the shimmer import |
| `elements-collapsible-root` | Collapsible for both flavors |
| `elements-href` | `safeHref` and image origin checks |
| `elements-range` | Clamping helpers |
| `elements-duration` | `formatDuration` |
| `elements-tokens` | `formatTokenCount` |
| `elements-task` | Task state, label and elapsed time |
| `elements-receipt-focus` | Keeps focus when an answered control becomes a receipt |
| `elements-portal-container` | `PortalContainerContext`, the container for popups inside a shadow root |
| `elements-modal-size` | Resizing for `assistant-modal` |
| `elements-model-selection` | State for the model selectors |
| `elements-context-display-state` | State for the context display |
| `elements-context-usage` | Colors and segments for the context display |
| `elements-attachment-state` | State for `attachment` |
| `elements-mcp-config-state` | State for `mcp-config` |
| `elements-generative-markdown` | Markdown inside `generative-ui` |
| `generative-ui-style` | CSS for `generative-ui` |
| `shimmer-style` | An `animate-shimmer` class that no element uses. Prefer `tw-shimmer` |
| `use-copy-to-clipboard` | Hook in `hooks/` |
| `use-attachment-src` | Hook in `hooks/` |
