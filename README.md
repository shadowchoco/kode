# LMStudio Chatbot (Windows)

## Overview
A Windows desktop chat application built with **Electron**, **Vite**, and vanilla **JavaScript**. It connects to a locally‑running **LM Studio** instance that serves the **Gemma** model via an OpenAI‑compatible HTTP API.

The UI uses a **glassmorphism** design (blurred translucent panels, dark theme) and a macOS‑style layout.

## Prerequisites
- **Node.js** (v20 or later) installed and available in your `PATH`.
- **LM Studio** running with the Gemma model exposed at `http://127.0.0.1:12345/v1/chat/completions` (or adjust the URL in `src/app.js`).
- **Git Bash** or PowerShell for running the commands below.

## Setup
```bash
# 1️⃣ Clone / navigate to the project directory
cd "z:/UAT/Website/LMStudioChatBot/2"

# 2️⃣ Install dependencies
npm install
```

## Development
```bash
# Starts Vite dev server (http://localhost:5173) and launches Electron
npm run dev
```
The Electron window will open and load the UI from the Vite dev server. You can edit files under `src/` and see live reloads.

## Production Build
```bash
# Build the static assets
npm run build

# Package a Windows installer (requires electron‑builder)
npm run electron:build
```
The installer will be generated in `dist/`.

## Customisation
- **API endpoint** – edit `LM_STUDIO_URL` in `src/app.js` if your LM Studio server uses a different host/port.
- **Accent colour / fonts** – modify the colour variables in `src/styles.css`.
- **Persist chat history** – you can extend `src/app.js` to write/read a JSON file using Node's `fs` API from the preload script.

---
If you run into any issues (e.g., Electron not starting, API connectivity), let me know and we can troubleshoot.
