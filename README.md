# GhostBrain

Invisible screen overlay that captures your screen and returns AI-powered coding solutions via OpenAI GPT-5 Vision. Completely hidden from screen sharing software (Zoom, Meet, Teams).

## Stack

- Electron + TypeScript
- React
- OpenAI GPT-5 (vision, reasoning, non-streaming)
- Electron `desktopCapturer` for screen capture

## Setup

```bash
npm install
cp .env.example .env
# add your OPENAI_API_KEY to .env
# optional: override OPENAI_MODEL (defaults to gpt-5), OPENAI_VOICE_MODEL
# (defaults to gpt-audio), and OPENAI_REASONING_EFFORT (low | medium | high)
```

## Run

```bash
# Development
npm run dev

# Production (macOS)
npm run build:mac && open dist/mac-arm64/GhostBrain.app
```

## macOS Permissions

On first run, grant **Screen Recording** permission to the app:
System Settings → Privacy & Security → Screen Recording

> Must be granted to the built `.app`, not the dev Electron binary.

## Hotkeys

| Shortcut  | Action                                 |
| --------- | -------------------------------------- |
| `⌘⇧Space` | Capture screen + get solution          |
| `⌘⇧H`     | Toggle overlay visibility              |
| `⌘⇧C`     | Clear solution                         |
| `⌘⇧V`     | Toggle voice (meeting) listening       |
| `⌘⇧A`     | Force-answer the current/last utterance |

## Voice (Meeting Mode)

Listens to the **other party's** audio in a meeting (system loopback, not your
mic). When they ask a question, GhostBrain transcribes the utterance, decides if
it's a real question, and writes the answer into the overlay automatically.

- Toggle from the **mic icon** in the pill or with `⌘⇧V`.
- A green dot = listening, amber dot = thinking.
- Detection is client-side VAD (silence ends an utterance) → OpenAI decides
  `is_question` and answers only when warranted. Last few utterances are kept as
  context for follow-ups.

**Audio capture** uses `auto` mode: native macOS system-audio loopback first,
falling back to a [BlackHole](https://existential.audio/blackhole/) virtual
device if the native stream is silent. For the BlackHole fallback, create a
**Multi-Output Device** (Audio MIDI Setup) routing meeting audio to both your
speakers and BlackHole, so you still hear the call.

> Requires **Screen Recording** permission (and, on macOS 14.2+, system audio
> capture). Privacy: voice is **opt-in**, off by default; no audio or
> transcripts are recorded or persisted.

## UI

- **Idle** — small draggable pill, invisible to screen capture
- **Active** — pill + solution panel below it
- **Eye icon** on the diamond — toggle solution panel visibility

## Key Features

- `setContentProtection(true)` — window is excluded from all screen capture
- `OPENAI_MODEL` defaults to `gpt-5-mini` (set to `gpt-5` after org verification; reasoning effort configurable via `OPENAI_REASONING_EFFORT`)
- Two-pointer / optimal algorithm preference enforced via system prompt
- Multiline condition formatting enforced
- Raw code output, no markdown fences, no explanations
