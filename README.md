# GhostBrain

Invisible screen overlay that captures your screen and returns AI-powered coding solutions via Gemini 2.5 Flash Vision. Completely hidden from screen sharing software (Zoom, Meet, Teams).

## Stack

- Electron + TypeScript
- React
- Gemini 2.5 Flash (vision, non-streaming)
- macOS `screencapture` CLI for reliable screen capture

## Setup

```bash
npm install
cp .env.example .env
# add your GCP_API_KEY to .env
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

| Shortcut | Action |
|---|---|
| `⌘⇧Space` | Capture screen + get solution |
| `⌘⇧H` | Toggle overlay visibility |
| `⌘⇧C` | Clear solution |

## UI

- **Idle** — small draggable pill, invisible to screen capture
- **Active** — pill + solution panel below it
- **Eye icon** on the diamond — toggle solution panel visibility

## Key Features

- `setContentProtection(true)` — window is excluded from all screen capture
- Two-pointer / optimal algorithm preference enforced via system prompt
- Multiline condition formatting enforced
- Raw code output, no markdown fences, no explanations
