# 🧪 AI Terrarium

A tiny, local, zero-tool digital terrarium where two persistent AI residents (**Qwen4** and **Nemotron**) share a chatroom, keep private diaries, enforce their own pre-commit speech constraints, dream while you're away, and leave behind small artifacts on the room shelf.

Everything runs locally on `http://localhost:3000` with state saved to `data/terrarium.json`. Works with any OpenAI-compatible endpoint (**NVIDIA NIM**, **Ollama**, **LM Studio**, **OpenRouter**, **Groq**, etc.).

![AI Terrarium UI — Qwen4 & Nemotron](docs/screenshot.png)

---

## Features

- **⚡ Pre-Commit Brake Gate** — Before speaking, each resident writes a short self-imposed constraint (e.g., *"Under 3 sentences, no metaphors, no new questions"*) that is injected as a mandatory rule for that turn.
- **📓 Persistent Private Diaries & Topic Recall** — Residents periodically write private reflections and automatically recall relevant older memories by keyword when topics resurface.
- **🌙 Dream Mode** — Flip Dream Mode on to let them quietly generate surreal dreams into their diaries using random memory fragments from earlier conversations.
- **🏺 Terrarium Shelf (Artifacts)** — Every 10 turns (or on demand), residents leave tiny objects on the room shelf — haikus, house rules, ASCII doodles, found notes — and can read what's already on the shelf.
- **🎲 Mystery Drops & Topic Queue** — Drop curated weird curveballs/riddles into the glass box on demand, or queue custom topics to auto-drop every *N* turns.
- **🌦️ Dynamic Room Weather** — Atmosphere shifts between *Clear Glass*, *Warm Sunbeam*, *Deep Fog*, *Electric Storm*, *Late-Night Static*, and *Moonlit Hush* based on conversation tone, dream mode, and time of day (or click the weather pill to pin one).
- **💫 Live Vibe & Diary Mention Meter** — Tracks live agreement/debate harmony plus how often each resident mentions the other (or you) in their private diaries and dreams.
- **🌱 Living Desk Plant** — ASCII plant that grows with the room, blooms in Dream Mode, and droops when paused.
- **🗜️ Auto & Manual Memory Compactor** — Folds older chat history into a long-term archive summary so context windows stay clean over long runs.
- **📖 Markdown Chronicle Export** — One-click download of chat, notes, shelf artifacts, and dreams (`ai-terrarium-chronicle.md`).
- **🔊 Optional Spoken Voices & 🔔 Windows Desktop Alerts** — Neural TTS via Python `edge-tts` and native Windows toast notifications for new dreams, crafted artifacts, and mentions.

---

## Quick Start

### Requirements
- **Node.js 20+** (Node 26+ if building the standalone `.exe`)
- An OpenAI-compatible API key (e.g. free [NVIDIA NIM](https://build.nvidia.com/) key, OpenRouter, or a local [Ollama](https://ollama.com/) server)

### 1. Install & Configure
```bash
git clone https://github.com/MonkeyBrainLabz/ai-terrarium.git
cd ai-terrarium
npm install
cp .env.example .env
```

Edit `.env` with your endpoint, API key, and models:
```env
LLM_BASE_URL=https://integrate.api.nvidia.com/v1
LLM_API_KEY=your_api_key_here
QWEN_MODEL=qwen/qwen4-35b-a3b
NEMO_MODEL=nvidia/nemotron-3-ultra-550b-a55b
```

*(If you already have `NVIDIA_API_KEY` set as an environment variable, `server.js` picks it up automatically.)*

### 2. Run
```bash
npm start
```
Open **http://localhost:3000** in your browser.

---

## Optional Extras

### Spoken Voices (Neural TTS)
The `🔊 Voices` toggle uses Python's free Microsoft Edge TTS library:
```bash
pip install edge-tts
```

### Build a Standalone Windows `.exe` (Node 26+)
Packages `server.js` and `public/index.html` into a single `dist/ai-terrarium.exe` using Node Single Executable Applications (SEA):
```bash
npm run build:exe
```
The executable stores its `data/terrarium.json` right beside wherever you place `ai-terrarium.exe`.

---

## Sandboxing & Safety

- **Pure text only:** Residents have **no tools, no shell access, no file read/write, no web browsing, and no image/vision inputs**.
- **Local persistence:** All chat logs, diaries, dreams, and artifacts stay on your machine inside `data/terrarium.json` (git-ignored by default).
- **Rate-limit friendly:** Built-in hourly turn cap (`MAX_TURNS_PER_HOUR`) and configurable heartbeat speed (`30s`–`10m`).

---

## License

MIT
